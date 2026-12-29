package com.teampulse.module.library;

import java.io.*;
import java.math.BigInteger;
import java.util.regex.Pattern;
import org.apache.poi.xwpf.usermodel.*;
import static com.teampulse.module.library.TextIndex.invalid;

final class ReportWriter {
    private static final Pattern CITATION=Pattern.compile("^\\[\\d+]");
    private ReportWriter() {}
    static byte[] render(String body) throws IOException {
        if(body==null||body.isBlank()||body.length()>350000)throw invalid("报告为空或超过 35 万字，请分批导出");
        try(var doc=new XWPFDocument();var out=new ByteArrayOutputStream()){
            doc.getProperties().getCoreProperties().setCreator("TeamPulse");
            // A4 and 2 cm margins, in twentieths of a point. Avoid Word's template defaults.
            var section=doc.getDocument().getBody().addNewSectPr();
            var page=section.addNewPgSz();
            page.setW(BigInteger.valueOf(11906));
            page.setH(BigInteger.valueOf(16838));
            var margins=section.addNewPgMar();
            var margin=BigInteger.valueOf(1134);
            margins.setTop(margin);
            margins.setBottom(margin);
            margins.setLeft(margin);
            margins.setRight(margin);
            var styles=doc.createStyles();
            var headingStyle=org.openxmlformats.schemas.wordprocessingml.x2006.main.CTStyle.Factory.newInstance();
            headingStyle.setStyleId("Heading1");
            headingStyle.setType(org.openxmlformats.schemas.wordprocessingml.x2006.main.STStyleType.PARAGRAPH);
            headingStyle.addNewName().setVal("heading 1");
            headingStyle.addNewPPr().addNewOutlineLvl().setVal(BigInteger.ZERO);
            styles.addStyle(new XWPFStyle(headingStyle));
            int count=0;
            boolean appendix=false;
            for(String line:body.split("\\R")){
                if(line.isBlank())continue;
                if(++count>4500)throw invalid("段落过多，请分批导出");
                boolean title=line.startsWith("# "), heading=line.startsWith("## ");
                var p=doc.createParagraph();
                var options=p.getCTP().addNewPPr();
                if(title||heading)options.addNewKeepNext();
                if(title||heading||line.length()<=240&&CITATION.matcher(line).find())options.addNewKeepLines();
                options.addNewWidowControl();
                options.addNewSnapToGrid().setVal(false);
                if(heading){
                    p.setStyle("Heading1");
                    if(line.equals("## 引用原文")){
                        appendix=true;
                        p.setPageBreak(true);
                    }
                }
                if(title)p.setAlignment(ParagraphAlignment.CENTER);
                p.setSpacingBefore(heading?105:0);
                p.setSpacingAfter(title?135:appendix?70:40);
                p.setSpacingBetween(appendix?1.2:1.04);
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
