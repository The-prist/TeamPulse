package com.teampulse.module.library;

import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.TransactionException;

import java.io.IOException;
import java.util.List;
import java.util.concurrent.*;

import static com.teampulse.module.library.EmbeddingStore.*;

@Slf4j
@Component
@ConditionalOnProperty(name="LIBRARY_EMBEDDING_PREWARM",havingValue="true",matchIfMissing=true)
final class EmbeddingPrewarm {
    private static final int LIMIT=8;
    private final EmbeddingClient client;
    private final EmbeddingStore store;
    private final ScheduledExecutorService executor=Executors.newSingleThreadScheduledExecutor(r->{
        var thread=new Thread(r,"library-embedding-prewarm");
        thread.setDaemon(true);
        return thread;
    });
    private int round;
    private long backoff=1000;
    private String pausedFor;

    EmbeddingPrewarm(EmbeddingClient client,EmbeddingStore store){
        this.client=client;
        this.store=store;
    }

    @EventListener(ApplicationReadyEvent.class)
    void start(){executor.schedule(this::tick,1,TimeUnit.SECONDS);}

    @PreDestroy
    void stop(){executor.shutdownNow();}

    private void tick(){
        long delay=nextDelayMillis();
        if(!executor.isShutdown())executor.schedule(this::tick,delay,TimeUnit.MILLISECONDS);
    }

    // One outstanding task, independent of the shared attendance scheduler. The DB owns the backlog.
    long nextDelayMillis(){
        try{
            var model=client.embed(List.of()).model();
            var tasks=work(model);
            for(var task:tasks){
                var passage=task.passage();
                try{
                    // One at a time so a rejected passage cannot consume its neighbors' retry budgets.
                    var result=client.embed(List.of(passage.body()));
                    if(!model.equals(result.model()))throw new IOException("Embedding model changed");
                    store.save(model,List.of(new Fragment(passage,passage.body(),result.vectors().get(0))));
                }catch(EmbeddingClient.InvalidEmbedding rejected){
                    store.failed(model,task);
                }catch(DataAccessException failure){
                    if(!rowRejected(failure))throw failure;
                    store.failed(model,task);
                    log.warn("Library embedding prewarm recorded a rejected cache write");
                }catch(IOException unavailable){
                    // A timeout/5xx for one input must not pin the queue. Spend its budget
                    // only if the same adapter can still answer a text-free health probe.
                    if(model.equals(client.embed(List.of()).model()))store.failed(model,task);
                    throw unavailable;
                }
            }
            backoff=1000;
            pausedFor=null;
            return tasks.isEmpty()?3000:100;
        }catch(InterruptedException interrupted){
            Thread.currentThread().interrupt();
            return 1000;
        }catch(DataAccessException|TransactionException unavailable){
            return retry("cache storage unavailable");
        }catch(IOException unavailable){
            return retry("adapter unavailable");
        }catch(RuntimeException unexpected){
            return retry("unexpected worker failure");
        }
    }

    private long retry(String reason){
        // Only fixed categories are safe here. SQL exceptions can include document content.
        backoff=Math.min(60000,backoff*2);
        if(!reason.equals(pausedFor)){
            log.warn("Library embedding prewarm paused ({}), retry in {} ms",reason,backoff);
            pausedFor=reason;
        }
        return backoff;
    }

    private List<Candidate> work(String model){
        var orders=Order.values();
        var order=orders[round];
        round=(round+1)%orders.length;
        var tasks=store.pending(model,order,LIMIT);
        if(!tasks.isEmpty())return tasks;
        return store.pending(model,order==Order.PREVIOUS_MODEL?Order.NEWEST:Order.PREVIOUS_MODEL,LIMIT);
    }
}
