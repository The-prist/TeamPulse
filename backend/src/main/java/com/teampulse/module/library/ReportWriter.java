package com.teampulse.module.library;

import java.io.*;
import org.apache.poi.xwpf.usermodel.*;
import static com.teampulse.module.library.TextIndex.invalid;

final class ReportWriter {
    private ReportWriter() {}
    static byte[] render(String body) throws IOException {
        if(body==null||body.isBlank()||body.length()>350000)throw invalid("报告为空或超过 35 万字，请分批导出");
        try(var doc=new XWPFDocument();var out=new ByteArrayOutputStream()){
            doc.getProperties().getCoreProperties().setCreator("TeamPulse");
            var styles=doc.createStyles();
            var headingStyle=org.openxmlformats.schemas.wordprocessingml.x2006.main.CTStyle.Factory.newInstance();
            headingStyle.setStyleId("Heading1");
            headingStyle.setType(org.openxmlformats.schemas.wordprocessingml.x2006.main.STStyleType.PARAGRAPH);
            headingStyle.addNewName().setVal("heading 1");
            headingStyle.addNewPPr().addNewOutlineLvl().setVal(java.math.BigInteger.ZERO);
            styles.addStyle(new XWPFStyle(headingStyle));
            int count=0;
            for(String line:body.split("\\R")){
                if(line.isBlank())continue;
                if(++count>4500)throw invalid("段落过多，请分批导出");
                boolean title=line.startsWith("# "), heading=line.startsWith("## ");
                var p=doc.createParagraph();
                if(heading){
                    p.setStyle("Heading1");
                    p.getCTP().getPPr().addNewKeepNext();
                    if(line.equals("## 引用原文"))p.setPageBreak(true);
                }
                if(title)p.setAlignment(ParagraphAlignment.CENTER);
                p.setSpacingBefore(heading?220:40);
                p.setSpacingAfter(title?300:100);
                p.setSpacingBetween(1.35);
                var r=p.createRun();
                r.setBold(title||heading);
                r.setColor(title?"133957":heading?"16665B":"263B4B");
                r.setFontFamily("Microsoft YaHei");
                r.setFontSize(title?20:heading?14:11);
                r.setText(line.replaceFirst("^#{1,2} ",""));
            }
            doc.write(out);
            return out.toByteArray();
        }
    }
}
