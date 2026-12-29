package com.teampulse.module.library;

import com.teampulse.common.exception.*;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.xwpf.usermodel.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.*;

final class TextIndex {
    record Passage(String locator, String body, List<String> entities) {}
    record Document(String category, List<Passage> passages) {}
    static BizException invalid(String message) { return BizException.of(ErrorCode.BAD_REQUEST,message); }

    static String classify(String s) {
        String best="其他资料"; int top=0;
        for(String row:List.of("测试报告 回归 测试用例 复测 缺陷 遗留问题 通过率 截断","会议纪要 周会 会议 参会 会议室 议程 会上 纪要",
            "实验记录 实验 观察到 实验步骤 实验目的","需求分析 需求 用户希望 业务流程 用例图 用户故事",
            "交付记录 交付 上线 迭代 发布 里程碑","设计文档 架构 接口设计 数据库设计 系统设计 模块设计",
            "学习笔记 笔记 概念 课堂 知识点 指的是 是指 定义 复习")){
            String[] parts=row.split(" ");
            int n=0;
            for(int i=1;i<parts.length;i++)if(s.contains(parts[i]))n++;
            if(n>top){top=n;best=parts[0];}
        }
        return best;
    }
    // “以上为系统演示材料”一类句子的前缀不代表系统名，不能作为跨文档连线。
    private static final Set<String> GENERIC_PREFIXES=Set.of(
        "以上为","以下为","以上是","以下是","这是","这个","该项","当前","本次","本套","我们的");
    static boolean meaningfulEntity(String token){
        return token!=null&&!token.isBlank()&&!GENERIC_PREFIXES.contains(token.strip());
    }
    static final Pattern NAMED=Pattern.compile("(?i)[a-z][a-z0-9_.+-]{1,30}|[《“「]([^》”」]{2,22})[》”」]|(?:代号|编号|称为|名为|项目名称)(?:为|是|[:：])?\\s*([\\p{IsHan}]{2,8})|(?:^|[。；\\s])([\\p{IsHan}]{2,6}?)(?=项目|系统|平台|的交付|尚有|已交付)");
    static final String TERMS="知识图谱 人工智能 语义检索 大语言模型 检索增强生成 数据库设计 访问控制 用户认证 需求分析 项目管理 文件管理 权限管理 数据库 事务 隔离级别 原子性 一致性 隔离性 持久性 不可重复读 并发 网络安全 机器学习 深度学习 线性代数 数据结构 操作系统 计算机网络 交付批次";
    private static void add(List<String[]> raw,String loc,String text){
        text=text.replace("\u0000","").strip();
        for(int i=0;i<text.length();) {
            if(raw.size()>=600)throw invalid("正文超过 600 个片段，请拆分文档");
            int end=Math.min(text.length(),i+450);
            if(end<text.length()&&Character.isHighSurrogate(text.charAt(end-1)))end--;
            raw.add(new String[]{loc+(i==0?"":" · "+(i/450+1)),text.substring(i,end)});
            i=end;
        }
    }
    static Document parse(String kind,byte[] data){
        List<String[]> raw=new ArrayList<>();
        try {
            switch(kind){
                case "jpg","jpeg","png" -> add(raw,"图片 OCR",LocalOcr.read(data,kind));
                case "pdf" -> {
                    try(var pdf=Loader.loadPDF(data)){
                        if(pdf.isEncrypted()||pdf.getNumberOfPages()>100) throw invalid("仅支持未加密、100 页以内的 PDF");
                        var reader=new PDFTextStripper();
                        var renderer=new org.apache.pdfbox.rendering.PDFRenderer(pdf);
                        int scans=0;
                        for(int i=1;i<=pdf.getNumberOfPages();i++){
                            reader.setStartPage(i);reader.setEndPage(i);
                            String text=reader.getText(pdf);
                            if(!text.isBlank())add(raw,"第"+i+"页",text);
                            else if(LocalOcr.supported()&&pdf.getPage(i-1).getResources()!=null
                                &&pdf.getPage(i-1).getResources().getXObjectNames().iterator().hasNext()){
                                if(++scans>5)throw invalid("单份 PDF 最多识别 5 个扫描页，请拆分上传");
                                var box=pdf.getPage(i-1).getCropBox();
                                float scale=Math.min(2.5f,2200f/Math.max(box.getWidth(),box.getHeight()));
                                var image=renderer.renderImage(i-1,scale);
                                var buffer=new ByteArrayOutputStream();
                                javax.imageio.ImageIO.write(image,"png",buffer);
                                String recognized=LocalOcr.read(buffer.toByteArray(),"png");
                                if(recognized.isBlank())throw invalid("第"+i+"页未识别到文字，请检查扫描质量");
                                add(raw,"第"+i+"页 OCR",recognized);
                            }
                        }
                    }
                }
                case "docx" -> {
                    try(var doc=new XWPFDocument(new ByteArrayInputStream(data))){
                        int n=0;
                        for(var block:doc.getBodyElements()){
                            n++;
                            if(block instanceof XWPFParagraph p) add(raw,"段落"+n,p.getText());
                            if(block instanceof XWPFTable t)add(raw,"表格"+n,t.getText());
                        }
                    }
                }
                case "txt","md" -> {
                    var lines=StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(data)).toString().split("\\R");
                    for(int n=0;n<lines.length;n++)add(raw,"第"+(n+1)+"行",lines[n]);
                }
                default -> throw invalid("支持 DOCX、PDF、UTF-8 TXT、Markdown、PNG 和 JPEG");
            }
        } catch(BizException ex){throw ex;}
        catch(Exception ex){throw invalid("文档解析失败，请检查格式、编码或密码");}
        if(raw.isEmpty())throw invalid("未提取到正文，请检查图片质量或服务器 OCR 支持");
        String all=String.join("\n",raw.stream().map(r->r[1]).toList());
        Set<String> dict=new LinkedHashSet<>(List.of(TERMS.split(" ")));
        Matcher m=NAMED.matcher(all);
        while(m.find()&&dict.size()<350){
            String token=m.group();
            for(int g=1;g<=m.groupCount();g++)if(m.group(g)!=null)token=m.group(g);
            if(meaningfulEntity(token))dict.add(token);
        }
        return new Document(classify(all),raw.stream().map(r->new Passage(r[0],r[1],
            dict.stream().filter(r[1]::contains).limit(14).toList())).toList());
    }
}
