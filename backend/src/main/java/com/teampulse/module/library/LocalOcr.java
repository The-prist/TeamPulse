package com.teampulse.module.library;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.concurrent.*;
import javax.imageio.ImageIO;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import static com.teampulse.module.library.TextIndex.invalid;

final class LocalOcr {
    private static final Semaphore slots=new Semaphore(2);
    private static final String TESSERACT="/usr/bin/tesseract";
    private static final boolean WINDOWS=System.getProperty("os.name","").startsWith("Windows");
    static boolean supported(){
        return WINDOWS || ("Linux".equals(System.getProperty("os.name"))
            && Boolean.parseBoolean(System.getenv("LIBRARY_LINUX_OCR"))
            && Files.isExecutable(Path.of(TESSERACT)));
    }
    static float renderScale(PDPage page) throws IOException {
        var box=page.getCropBox();
        float w=box.getWidth(),h=box.getHeight();
        if(!(w>0&&h>0&&Float.isFinite(w)&&Float.isFinite(h)))throw invalid("无法识别扫描页尺寸");
        float limit=Math.min(2.5f,2200f/Math.max(w,h));
        // A full-page scan already has a native pixel grid. Enlarging it can
        // turn Chinese glyphs into Latin noise. Still render the visible page
        // (including its crop and overlays), never index the raw embedded file.
        var resources=page.getResources();
        if(resources==null)return limit;
        var names=resources.getXObjectNames().iterator();
        if(!names.hasNext())return limit;
        var name=names.next();
        if(names.hasNext()||!(resources.getXObject(name) instanceof PDImageXObject image))return limit;
        float sx=image.getWidth()/w,sy=image.getHeight()/h;
        if(Math.max(image.getWidth(),image.getHeight())>=960&&Math.abs(sx-sy)<=0.02f*Math.min(sx,sy))
            return Math.min(limit,Math.max(sx,sy));
        return limit;
    }
    static String read(byte[] bytes,String type) throws IOException {
        if(!supported())throw invalid("当前服务器未启用本地 OCR，请上传可复制文字的文档");
        try(var input=ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))){
            var candidates=ImageIO.getImageReaders(input);
            if(!candidates.hasNext())throw invalid("无法读取图片");
            var reader=candidates.next();
            try{
                reader.setInput(input);
                if(!reader.getFormatName().equalsIgnoreCase(type.equals("jpg")?"jpeg":type))
                    throw invalid("图片内容与扩展名不符");
                if(reader.getWidth(0)>4096||reader.getHeight(0)>4096)throw invalid("图片长宽不能超过 4096 像素");
            }finally{reader.dispose();}
        }
        if(!slots.tryAcquire())throw invalid("本地文字识别繁忙，请稍后再试");
        try{
            ProcessBuilder builder;
            if(WINDOWS){
                try(var resource=LocalOcr.class.getResourceAsStream("/library-ocr.ps1")){
                    if(resource==null)throw invalid("缺少本地文字识别组件");
                    var script=new String(resource.readAllBytes(),StandardCharsets.UTF_8);
                    var command=Base64.getEncoder().encodeToString(script.getBytes(StandardCharsets.UTF_16LE));
                    builder=new ProcessBuilder("powershell.exe","-NoProfile","-NonInteractive","-EncodedCommand",command);
                }
            }else{
                builder=new ProcessBuilder(TESSERACT,"stdin","stdout","-l","chi_sim+eng","--psm","6");
                builder.environment().clear();
                builder.environment().put("OMP_THREAD_LIMIT","1");
                builder.environment().put("LANG","C.UTF-8");
            }
            return recognize(builder.redirectError(ProcessBuilder.Redirect.DISCARD).start(),bytes,WINDOWS,14000);
        }finally{slots.release();}
    }

    static String recognize(Process process,byte[] bytes,boolean encode,long timeoutMillis){
        // Drain stdout concurrently. Tesseract waits for EOF before processing stdin.
        var pool=Executors.newFixedThreadPool(2);
        try{
            var writer=pool.submit(()->{
                try(var out=process.getOutputStream()){
                    if(encode){out.write(Base64.getEncoder().encode(bytes));out.write('\n');}
                    else out.write(bytes);
                }
                return null;
            });
            var reader=pool.submit(()->{
                try(var in=process.getInputStream()){
                    byte[] data=in.readNBytes(262145);
                    if(data.length>262144)throw new IOException("OCR output limit");
                    return new String(data,StandardCharsets.UTF_8);
                }
            });
            if(!process.waitFor(timeoutMillis,TimeUnit.MILLISECONDS)||process.exitValue()!=0)
                throw invalid("文字识别失败，请检查 OCR 语言包和图片质量");
            writer.get(2,TimeUnit.SECONDS);
            return reader.get(2,TimeUnit.SECONDS).replaceAll("(?<=\\p{IsHan})[ \\t]+(?=\\p{IsHan})","").strip();
        }catch(InterruptedException e){
            Thread.currentThread().interrupt();
            throw invalid("识别已中断");
        }catch(ExecutionException|TimeoutException e){throw invalid("读取文字识别结果失败");}
        finally{process.destroyForcibly();pool.shutdownNow();}
    }
}
