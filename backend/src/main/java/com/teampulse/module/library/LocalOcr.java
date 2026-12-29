package com.teampulse.module.library;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.concurrent.*;
import javax.imageio.ImageIO;
import static com.teampulse.module.library.TextIndex.invalid;

final class LocalOcr {
    private static final Semaphore slots=new Semaphore(2);
    static boolean supported(){
        return System.getProperty("os.name","").startsWith("Windows");
    }
    static String read(byte[] bytes,String type) throws IOException {
        if(!supported())throw invalid("当前服务器未启用 Windows OCR");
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
        try(var resource=LocalOcr.class.getResourceAsStream("/library-ocr.ps1")){
            var script=new String(resource.readAllBytes(),StandardCharsets.UTF_8);
            var command=Base64.getEncoder().encodeToString(script.getBytes(StandardCharsets.UTF_16LE));
            var process=new ProcessBuilder("powershell.exe","-NoProfile","-NonInteractive","-EncodedCommand",command)
                .redirectError(ProcessBuilder.Redirect.DISCARD).start();
            try{
                var io=CompletableFuture.supplyAsync(()->{
                    try(var out=process.getOutputStream();var in=process.getInputStream()){
                        out.write(Base64.getEncoder().encode(bytes));
                        out.write('\n');
                        out.flush();
                        return new String(in.readAllBytes(),StandardCharsets.UTF_8);
                    }catch(IOException e){throw new UncheckedIOException(e);}
                });
                if(!process.waitFor(14,TimeUnit.SECONDS)||process.exitValue()!=0)
                    throw invalid("文字识别失败，请检查 Windows OCR 语言包和图片质量");
                return io.get(2,TimeUnit.SECONDS).replaceAll("(?<=\\p{IsHan})[ \\t]+(?=\\p{IsHan})","").strip();
            }catch(InterruptedException e){
                Thread.currentThread().interrupt();
                throw invalid("识别已中断");
            }catch(ExecutionException|TimeoutException e){throw invalid("读取文字识别结果失败");}
            finally{process.destroyForcibly();}
        }finally{slots.release();}
    }
}
