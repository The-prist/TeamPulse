package com.teampulse.module.library;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.teampulse.common.exception.GlobalExceptionHandler;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.List;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;

@Testcontainers(disabledWithoutDocker=true)
class LibraryUploadPathTest {
    @Container static final MySQLContainer<?> MYSQL=new MySQLContainer<>("mysql:8.0")
        .withDatabaseName("upload_path_test").withUsername("root").withPassword("local-test")
        .withCommand("--character-set-server=utf8mb4","--collation-server=utf8mb4_unicode_ci");
    static final String SPACE="p7";
    static final ObjectMapper JSON=new ObjectMapper();
    static Library library;
    static JdbcTemplate db;
    static TransactionTemplate tx;
    static MockMvc mvc;

    @BeforeAll static void setup(){
        var source=new DriverManagerDataSource(MYSQL.getJdbcUrl(),MYSQL.getUsername(),MYSQL.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
        db=new JdbcTemplate(source);
        tx=new TransactionTemplate(new DataSourceTransactionManager(source));
        db.update("INSERT INTO user(user_id,username,password,email) VALUES(7,'reader','unused','reader@example.invalid')");
        library=new Library(db){@Override long uid(){return 7;}};
        mvc=MockMvcBuilders.standaloneSetup(new LibraryController(library,null,null,null))
            .setControllerAdvice(new GlobalExceptionHandler(new SimpleMeterRegistry())).build();
    }
    @AfterEach void clear(){db.update("DELETE FROM library_item");}

    private String folder(String parent,String name){
        return tx.execute(status->library.createFolder(SPACE,parent,name,null));
    }
    private int send(String parent,String name,String... path){
        var request=multipart("/api/v1/library/"+SPACE+"/upload")
            .file(new org.springframework.mock.web.MockMultipartFile("file",name,"text/plain","测试正文".getBytes(UTF_8)))
            .param("parent",parent).param("tag","测试 A","立项").param("category","手动分类");
        if(path.length>0)request.param("expectedPath",path);
        return tx.execute(status->{
            try{return mvc.perform(request).andReturn().getResponse().getStatus();}
            catch(Exception ex){throw new AssertionError(ex);}
        });
    }

    @Test void aMovedOrRenamedAncestorRejectsTheNextFileButLegacyUploadsRemainCompatible() throws Exception {
        var top=folder("","归档");
        var leaf=folder(top,"会议, 记录");
        var other=folder("","新位置");
        String path=JSON.writeValueAsString(List.of(new Library.PathSegment(top,"归档"),new Library.PathSegment(leaf,"会议, 记录")));
        assertEquals(200,send(leaf,"first.txt",path));
        var first=library.list(SPACE).stream().filter(i->i.name().equals("first.txt")).findFirst().orElseThrow();
        assertEquals(leaf,first.parent());
        assertEquals(List.of("测试 A","立项"),first.tags());
        assertEquals("手动分类",first.category());
        tx.executeWithoutResult(status->library.edit(SPACE,top,new Library.Edit("改名",null,null)));
        assertEquals(409,send(leaf,"renamed.txt",path));
        tx.executeWithoutResult(status->library.edit(SPACE,top,new Library.Edit("归档",other,null)));
        assertEquals(409,send(leaf,"moved.txt",path));
        assertEquals(409,send(leaf,"omitted-chain.txt","[]"));
        assertEquals(409,send(other,"different.txt",path));
        assertEquals(200,send(leaf,"legacy.txt"));
        assertEquals(200,send("","root.txt","[]"));
        assertEquals(3,library.list(SPACE).stream().filter(i->!"folder".equals(i.kind())).count());
        assertEquals(3,db.queryForObject("SELECT COUNT(*) FROM library_passage",Integer.class));
    }

    @Test void malformedOrDuplicatedPathsNeverFallBackToUncheckedUploads(){
        for(String value:List.of("","null","{}","[] []","[null]","[{\"id\":2,\"name\":\"x\"}]",
                "[{\"id\":\"a\",\"id\":\"b\",\"name\":\"x\"}]")){
            assertEquals(400,send("","malformed.txt",value),value);
        }
        assertEquals(400,send("","duplicate.txt","[]","[]"));
        assertTrue(library.list(SPACE).isEmpty());
    }
}
