"""Тестовые файлы: маленький EPUB, SRT и 7-секундное MP4 (нужен ffmpeg)."""
import os, subprocess, zipfile
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')
os.makedirs(D, exist_ok=True)
z = zipfile.ZipFile(os.path.join(D, 'test.epub'), 'w')
z.writestr('mimetype', 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
z.writestr('OEBPS/content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Test Tale</dc:title><dc:creator>Jane Doe</dc:creator></metadata><manifest><item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch%202.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>')
z.writestr('OEBPS/text/ch1.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><h2>Chapter I. The Beginning</h2><p>Naruto was running through the forest. He stopped and looked around.</p><p>"Mr. Smith, are you coming?" she asked. The children laughed.</p></body></html>')
z.writestr('OEBPS/text/ch 2.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><h2>Chapter II. The End</h2><div><p>They walked home together, tired but happy. It was a long day.</p></div></body></html>')
z.close()
open(os.path.join(D, 'ep1.srt'), 'w').write('1\n00:00:00,500 --> 00:00:02,000\nHey, wait for me!\n\n2\n00:00:02,200 --> 00:00:04,000\nI won\'t give up, believe it!\n\n3\n00:00:04,200 --> 00:00:06,000\nWe\'re running out of time.\n')
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440',
                '-t', '7', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', os.path.join(D, 'ep1.mp4')], check=True)
print('fixtures ready in', D)
