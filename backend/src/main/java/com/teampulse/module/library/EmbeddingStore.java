package com.teampulse.module.library;

import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;
import java.util.stream.Collectors;

@Component
final class EmbeddingStore {
    private final JdbcTemplate db;
    private final TransactionTemplate transaction;

    EmbeddingStore(JdbcTemplate db,PlatformTransactionManager manager){
        this.db=db;
        transaction=new TransactionTemplate(manager);
        transaction.setIsolationLevel(TransactionTemplate.ISOLATION_READ_COMMITTED);
    }

    record Passage(String id,int seq,int revision,long epoch,String body){
        static Passage of(Library.Row row){
            return new Passage(row.id(),row.seq(),row.revision(),row.embeddingEpoch(),row.body());
        }
    }
    record Fragment(Passage passage,String text,EmbeddingVector vector){}
    private record Position(String id,int seq){}

    private static String hash(String text){
        try{
            var digest=MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().withUpperCase().formatHex(digest);
        }catch(NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}
    }

    // Only the authorized rows from Library.rows() can contribute vectors to this batch.
    EmbeddingVector[] load(List<Library.Row> rows,SemanticSearch.Batch batch,String model,int dimensions){
        var result=new EmbeddingVector[batch.passages().size()];
        if(rows.isEmpty())return result;
        var positions=new HashMap<Position,Integer>();
        var ids=new LinkedHashSet<String>();
        for(int i=0;i<rows.size();i++){
            var row=rows.get(i);
            positions.put(new Position(row.id(),row.seq()),i);
            ids.add(row.id());
        }
        var fragments=new LinkedHashMap<String,Integer>();
        for(int i=0;i<batch.passages().size();i++)fragments.put(hash(batch.passages().get(i)),i);
        var args=new ArrayList<Object>(List.of(model,dimensions));
        args.addAll(ids);
        args.addAll(fragments.keySet());
        String sql="""
            SELECT e.item_id,e.seq,e.revision,p.embedding_epoch,HEX(e.fragment_hash),e.vector_data
            FROM library_embedding e JOIN library_item f ON f.id=e.item_id
            JOIN library_passage p ON p.item_id=e.item_id AND p.seq=e.seq
            WHERE f.trash_at IS NULL AND f.revision=e.revision AND e.model_id=? AND e.dimensions=?
              AND e.item_id IN (%s) AND e.fragment_hash IN (%s)
            """.formatted(String.join(",",Collections.nCopies(ids.size(),"?")),
                         String.join(",",Collections.nCopies(fragments.size(),"UNHEX(?)")));
        db.query(sql,(RowCallbackHandler)rs->{
            var index=positions.get(new Position(rs.getString(1),rs.getInt(2)));
            var part=fragments.get(rs.getString(5));
            if(index==null||part==null||result[part]!=null||!batch.positions().get(index).contains(part))return;
            var row=rows.get(index);
            if(row.revision()!=rs.getInt(3)||row.embeddingEpoch()!=rs.getLong(4))return;
            try{result[part]=EmbeddingVector.decode(rs.getBytes(6),dimensions);}
            catch(IllegalArgumentException ignored){ /* recompute malformed entries */ }
        },args.toArray());
        return result;
    }

    private static Passage passage(ResultSet rs) throws SQLException {
        return new Passage(rs.getString(1),rs.getInt(2),rs.getInt(3),rs.getLong(4),rs.getString(5));
    }

    // Lock in the same parent/child order as replacement and deletion, only after CPU work.
    // Java String equality is exact even under a case/accent-insensitive MySQL collation.
    private Set<Passage> lockCurrent(String id,List<Integer> seqs){
        String sql="""
            SELECT p.item_id,p.seq,f.revision,p.embedding_epoch,p.body
            FROM library_item f STRAIGHT_JOIN library_passage p ON f.id=p.item_id
            WHERE f.id=? AND f.trash_at IS NULL AND p.seq IN (%s) FOR UPDATE
            """.formatted(String.join(",",Collections.nCopies(seqs.size(),"?")));
        var args=new ArrayList<Object>(List.of(id));
        args.addAll(seqs);
        return new HashSet<>(db.query(sql,(rs,n)->passage(rs),args.toArray()));
    }

    void save(String model,List<Fragment> writes){
        var files=writes.stream().collect(Collectors.groupingBy(w->w.passage().id()));
        for(var file:files.entrySet()){
            var parts=file.getValue();
            for(int i=0;i<parts.size();i+=32){
                var chunk=parts.subList(i,Math.min(i+32,parts.size()));
                transaction.executeWithoutResult(status->write(file.getKey(),chunk,model));
            }
        }
    }

    private void write(String id,List<Fragment> chunk,String model){
        var current=lockCurrent(id,chunk.stream().map(w->w.passage().seq()).distinct().toList());
        var vectors=new ArrayList<Object[]>();
        var complete=new ArrayList<Object[]>();
        for(var part:chunk){
            var row=part.passage();
            if(!current.contains(row))continue;
            vectors.add(new Object[]{id,row.seq(),hash(part.text()),row.revision(),model,
                part.vector().dimensions(),part.vector().bytes()});
            if(row.body().equals(part.text()))complete.add(new Object[]{model,id,row.seq()});
        }
        if(!vectors.isEmpty())db.batchUpdate("""
            INSERT INTO library_embedding(item_id,seq,fragment_hash,revision,model_id,dimensions,vector_data)
            VALUES(?,?,UNHEX(?),?,?,?,?) AS incoming
            ON DUPLICATE KEY UPDATE revision=incoming.revision,model_id=incoming.model_id,
                dimensions=incoming.dimensions,vector_data=incoming.vector_data
            """,vectors);
        if(!complete.isEmpty())db.batchUpdate("""
            UPDATE library_passage SET prewarm_model=?,prewarm_failures=0,prewarm_due=NULL WHERE item_id=? AND seq=?
            """,complete);
    }

    enum Order { NEWEST, OLDEST, PREVIOUS_MODEL }
    record Candidate(Passage passage,int failures,String previousModel,int previousFailures){
        Candidate(Passage passage,int failures){this(passage,failures,null,failures);}
    }

    List<Candidate> pending(String model,Order order,int limit){
        boolean stale=order==Order.PREVIOUS_MODEL;
        // A model change starts a new budget immediately, including for an unfinished retry.
        // Newest favours fresh files. Oldest gives due retries a turn during sustained uploads.
        String filter=stale?"p.prewarm_model<>?":"""
            p.prewarm_due<=NOW(6) AND (p.prewarm_model IS NULL OR
                (p.prewarm_model=? AND p.prewarm_failures IN (1,2)))
            """;
        String sql="""
            SELECT p.item_id,p.seq,f.revision,p.embedding_epoch,p.body,p.prewarm_model,p.prewarm_failures
            FROM library_passage p JOIN library_item f ON p.item_id=f.id
            WHERE f.trash_at IS NULL AND %s
            ORDER BY %s LIMIT ?
            """.formatted(filter,stale?"p.prewarm_model,p.prewarm_due":
                order==Order.NEWEST?"p.prewarm_model IS NULL DESC,p.prewarm_due DESC":"p.prewarm_due");
        return db.query(sql,(rs,n)->{
            String previous=rs.getString(6);
            int failures=rs.getInt(7);
            return new Candidate(passage(rs),model.equals(previous)?failures:0,previous,failures);
        },model,limit);
    }

    // JDBC may report MySQL trigger rejections as uncategorized batch exceptions.
    // Only data errors, constraints and explicit row rejections spend a passage's budget.
    static boolean rowRejected(DataAccessException error){
        if(error instanceof DataIntegrityViolationException)return true;
        if(error.getMostSpecificCause() instanceof SQLException sql){
            var state=Objects.toString(sql.getSQLState(),"");
            return state.startsWith("22")||state.startsWith("23")||state.equals("45000");
        }
        return false;
    }

    // A fresh transaction records the attempt even after the vector upsert rolled back.
    void failed(String model,Candidate candidate){
        var row=candidate.passage();
        int failures=candidate.failures()+1;
        transaction.executeWithoutResult(status->{
            if(!lockCurrent(row.id(),List.of(row.seq())).contains(row))return;
            // A late rejection cannot undo a successful save or spend a different model's attempt.
            db.update("""
                UPDATE library_passage SET prewarm_model=?,prewarm_failures=?,
                    prewarm_due=IF(?<3,NOW(6)+INTERVAL 30 SECOND,NULL)
                WHERE item_id=? AND seq=? AND prewarm_model <=> ? AND prewarm_failures=?
                """,model,failures,failures,row.id(),row.seq(),candidate.previousModel(),candidate.previousFailures());
        });
    }
}
