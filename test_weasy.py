from weasyprint import HTML

html = "<h1>Hello from WeasyPrint</h1><p>If you can read this, we're good.</p>"
HTML(string=html).write_pdf("test.pdf")
print("OK — test.pdf written")
