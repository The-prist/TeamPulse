package com.teampulse.module.library;
import com.teampulse.common.api.ApiResponse;
import com.teampulse.module.audit.annotation.Audited;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.*;
import org.springframework.web.multipart.MultipartFile;
import java.io.*;
import java.util.*;
import java.nio.charset.StandardCharsets;
import static com.teampulse.common.api.ApiResponse.ok;

@RestController
@RequestMapping("/api/v1/library")
public class LibraryController {
    private final Library lib;
    private final Synthesis ai;
    private final SemanticSearch semantic;
    LibraryController(Library lib,Synthesis ai,SemanticSearch semantic){
        this.lib=lib;this.ai=ai;this.semantic=semantic;
    }
    @PostMapping("/{key}/semantic")
    public ApiResponse<?> semantic(@PathVariable String key,@RequestBody SemanticSearch.Query query){
        return ok(semantic.search(key,query));
    }
    @GetMapping public ApiResponse<?> spaces(){return ok(Map.of("spaces",lib.spaces(),"model",ai.endpoint.isBlank()?"":ai.model));}
    @PostMapping("/chat")
    public ApiResponse<?> chat(@RequestBody Synthesis.Chat request) {
        return ok(ai.chat(request));
    }

    @GetMapping("/{key}") public ApiResponse<?> items(@PathVariable String key){return ok(lib.list(key));}
    @GetMapping("/{key}/duplicates")
    public ApiResponse<?> duplicates(@PathVariable String key){return ok(lib.duplicates(key));}
    @GetMapping("/{key}/trash")
    public ApiResponse<?> trash(@PathVariable String key){return ok(lib.trash(key));}
    @PostMapping("/{key}/trash/{id}/restore")
    @Audited(module="library",action="library.restore")
    public ApiResponse<?> restore(@PathVariable String key,@PathVariable String id){
        lib.recycle(key,id,false);return ok();
    }
    @DeleteMapping("/{key}/trash/{id}")
    @Audited(module="library",action="library.purge")
    public ApiResponse<?> purge(@PathVariable String key,@PathVariable String id){
        lib.recycle(key,id,true);return ok();
    }
    @GetMapping("/{key}/{id}/versions")
    public ApiResponse<?> versions(@PathVariable String key,@PathVariable String id){return ok(lib.versions(key,id));}
    @PostMapping("/{key}/{id}/versions/{revision}/restore")
    @Audited(module="library",action="library.revert")
    public ApiResponse<?> revert(@PathVariable String key,@PathVariable String id,@PathVariable int revision){
        lib.revert(key,id,revision);return ok();
    }
    @PostMapping("/{key}/folder")
    @Audited(module="library",action="library.folder")
    public ApiResponse<?> folder(@PathVariable String key,@RequestParam String name,@RequestParam(defaultValue="") String parent,
            @RequestBody(required=false) Library.FolderRequest request){
        return ok(lib.createFolder(key,parent,name,request));
    }
    @PostMapping("/{key}/upload")
    @Audited(module="library",action="library.upload")
    public ApiResponse<?> upload(@PathVariable String key,@RequestParam(defaultValue="") String parent,
        @RequestParam(required=false) String replace,@RequestParam MultipartFile file)throws IOException{
        return ok(lib.create(key,parent,file.getOriginalFilename(),file.getBytes(),replace));
    }
    @PutMapping("/{key}/{id}")
    @Audited(module="library",action="library.edit")
    public ApiResponse<?> edit(@PathVariable String key,@PathVariable String id,@RequestBody Library.Edit edit){
        lib.edit(key,id,edit);return ok();
    }
    @DeleteMapping("/{key}/{id}")
    @Audited(module="library",action="library.delete")
    public ApiResponse<?> delete(@PathVariable String key,@PathVariable String id){lib.delete(key,id);return ok();}
    @GetMapping("/{key}/{id}/download")
    public ResponseEntity<byte[]> download(@PathVariable String key,@PathVariable String id){
        var b=lib.download(key,id);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.APPLICATION_OCTET_STREAM)
            .header("Content-Disposition",ContentDisposition.attachment().filename(b.name(),StandardCharsets.UTF_8).build().toString()).body(b.bytes());
    }
    @PostMapping("/{key}/{id}/share")
    @Audited(module="library",action="library.share")
    public ApiResponse<?> share(@PathVariable String key,@PathVariable String id,@RequestParam String target){return ok(lib.share(key,id,target));}
    @GetMapping("/{key}/targets")
    public ApiResponse<?> targets(@PathVariable String key){return ok(lib.targets(key));}
    @GetMapping("/{key}/related")
    public ApiResponse<?> related(@PathVariable String key,@RequestParam String kind,@RequestParam long target){return ok(lib.related(key,kind,target));}
    @GetMapping("/{key}/{id}/links")
    public ApiResponse<?> links(@PathVariable String key,@PathVariable String id){return ok(lib.links(key,id));}
    @PostMapping("/{key}/{id}/link")
    @Audited(module="library",action="library.link")
    public ApiResponse<?> link(@PathVariable String key,@PathVariable String id,@RequestParam String kind,
        @RequestParam long target,@RequestParam(defaultValue="false") boolean remove){
        lib.link(key,id,kind,target,remove);return ok();
    }
    @GetMapping("/{key}/search")
    public ApiResponse<?> search(@PathVariable String key,@RequestParam String q){return ok(lib.search(key,q));}

    @PostMapping("/{key}/organize")
    @Audited(module="library",action="library.organize")
    public ApiResponse<?> organize(@PathVariable String key,@RequestBody Library.Batch batch){
        lib.organize(key,batch);
        return ok();
    }

    @PostMapping("/{key}/activity")
    public ApiResponse<?> activity(@PathVariable String key,@RequestBody List<String> ids){return ok(lib.activity(key,ids));}

    record Export(String text){}
    @PostMapping("/export/word")
    public ResponseEntity<byte[]> word(@RequestBody Export body)throws IOException{
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.wordprocessingml.document"))
            .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=report.docx")
            .body(ReportWriter.render(body.text()));
    }

    @PostMapping("/plan")
    public ApiResponse<?> plan(@RequestBody Synthesis.Chat request){return ok(ai.plan(request));}

    @PostMapping("/{key}/passages")
    public ApiResponse<?> passages(@PathVariable String key,@RequestBody List<String> ids){return ok(lib.rows(key,ids));}
    @PostMapping("/{key}/generate")
    public ApiResponse<?> generate(@PathVariable String key,@RequestBody Synthesis.Request request){return ok(ai.answer(key,request));}
}
