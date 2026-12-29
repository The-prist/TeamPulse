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
import com.teampulse.common.exception.BizException;

class LocalOcrTest {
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
