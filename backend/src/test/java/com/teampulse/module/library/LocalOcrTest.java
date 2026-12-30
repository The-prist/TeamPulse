package com.teampulse.module.library;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.*;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.*;
import javax.imageio.ImageIO;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.concurrent.TimeUnit;
import java.nio.charset.StandardCharsets;
import com.teampulse.common.exception.BizException;

class LocalOcrTest {
    @Test void avoidEnlargingFullPageScansWithoutUncoveringHiddenContent()throws Exception{
        try(var doc=new PDDocument()){
            var page=new PDPage(new org.apache.pdfbox.pdmodel.common.PDRectangle(960,360));
            doc.addPage(page);
            var raster=LosslessFactory.createFromImage(doc,new BufferedImage(1280,480,BufferedImage.TYPE_BYTE_GRAY));
            try(var content=new PDPageContentStream(doc,page)){content.drawImage(raster,0,0,960,360);}
            assertEquals(1280f/960,LocalOcr.renderScale(page),0.001);
            page.setCropBox(new org.apache.pdfbox.pdmodel.common.PDRectangle(600,360));
            assertEquals(2.5f,LocalOcr.renderScale(page),0.001);
            var large=new PDPage(new org.apache.pdfbox.pdmodel.common.PDRectangle(2500,1000));
            assertEquals(2200f/2500,LocalOcr.renderScale(large),0.001);
        }
    }
    private Process sample(byte[] output,boolean completed)throws Exception{
        var child=mock(Process.class);
        when(child.getInputStream()).thenReturn(new ByteArrayInputStream(output));
        when(child.getOutputStream()).thenReturn(new ByteArrayOutputStream());
        when(child.waitFor(80,TimeUnit.MILLISECONDS)).thenReturn(completed);
        return child;
    }
    @Test void bothWireFormats()throws Exception{
        for(boolean encoded:new boolean[]{true,false}){
            var process=sample("知 识 图谱 A B\n".getBytes(StandardCharsets.UTF_8),true);
            assertEquals("知识图谱 A B",LocalOcr.recognize(process,new byte[]{65},encoded,80));
            assertEquals(encoded?"QQ==\n":"A",process.getOutputStream().toString());
        }
    }
    @Test void failedOrStalledOrOversizeOcrDoesNotReturnPartialText()throws Exception{
        var broken=sample(new byte[]{65},true);
        when(broken.exitValue()).thenReturn(1);
        for(var p:new Process[]{broken,sample(new byte[0],false),sample(new byte[262145],true)}){
            assertThrows(BizException.class,()->LocalOcr.recognize(p,new byte[]{1},false,80));
            verify(p).destroyForcibly();
        }
    }
    @Test void rejectInvalidImage(){
        assertThrows(BizException.class,()->TextIndex.parse("png",new byte[]{0,1,2}));
    }
    @Test @EnabledOnOs(OS.WINDOWS)
    void readScans() throws Exception {
        var image=new BufferedImage(1100,280,BufferedImage.TYPE_INT_RGB);
        var g=image.createGraphics();
        g.setColor(Color.WHITE);g.fillRect(0,0,1100,280);
        g.setColor(Color.BLACK);g.setFont(new Font("Microsoft YaHei",Font.PLAIN,54));
        g.drawString("知识图谱与人工智能",50,110);
        g.drawString("文件管理系统需求分析",50,210);
        g.dispose();
        for(String kind:new String[]{"png","jpg","pdf"}){
            var out=new ByteArrayOutputStream();
            if(kind.equals("pdf")){
                try(var pdf=new PDDocument()){
                    var page=new PDPage();
                    pdf.addPage(page);
                    try(var content=new PDPageContentStream(pdf,page)){
                        content.drawImage(LosslessFactory.createFromImage(pdf,image),30,450,550,140);
                    }
                    pdf.save(out);
                }
            }else ImageIO.write(image,kind,out);
            java.nio.file.Files.write(java.nio.file.Path.of("target/scan."+kind),out.toByteArray());
            var passage=TextIndex.parse(kind,out.toByteArray()).passages().get(0);
            assertTrue(passage.locator().contains("OCR"));
            assertTrue(passage.body().contains("知识图谱"),passage.body());
            assertTrue(passage.entities().contains("人工智能"),passage.body());
        }
    }
}
