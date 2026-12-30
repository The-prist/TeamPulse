"""Build synthetic files locally: python -m pip install python-docx reportlab"""
import sys
from pathlib import Path
from docx import Document
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont

output = Path(sys.argv[1])
output.mkdir(parents=True, exist_ok=False)
doc = Document()
doc.add_heading("潮汐项目交付记录", 0)
doc.add_paragraph("这是跨段落与表格检索的合成样本。")
table = doc.add_table(rows=1, cols=3)
for cell, name in zip(table.rows[0].cells, ["场地", "编号", "复核人"]):
    cell.text = name
for i in range(24):
    cells = table.add_row().cells
    cells[0].text = "北馆" + str(i)
    cells[1].text = "TIDE%04d" % (4180 + i)
    cells[2].text = "海棠组"
doc.add_page_break()
doc.add_paragraph("本段包含连续文本与非基本平面字符。" + "复核样本" * 250 + "🌊 终验签章已归档。")
doc.save(output / "sample.docx")

pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
pdf = Canvas(str(output / "sample.pdf"), invariant=1)
for index in range(1, 13):
    pdf.setFont("STSong-Light", 16)
    pdf.drawString(50, 785, "潮汐项目 · 进度记录")
    pdf.setFont("Helvetica", 12)
    pdf.drawString(50, 745, "Release milestone %02d" % index)
    pdf.setFont("STSong-Light", 13)
    pdf.drawString(50, 695, "联调负责人为云杉组。" if index == 7 else "本页为设备与线缆点检记录。")
    pdf.showPage()
pdf.save()
(output / "sample.md").write_text("# 跟踪\n" + "已登记\n"*150 + "离线配额为 75 GiB。", encoding="utf-8")
