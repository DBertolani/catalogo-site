import json,sys,unittest
from pathlib import Path
from io import BytesIO
from unittest.mock import Mock
from PIL import Image
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/"scripts"))
import importlib.util\nspec=importlib.util.spec_from_file_location("gerar_logos_og",ROOT/"scripts"/"gerar-logos-og.py")\ng=importlib.util.module_from_spec(spec);spec.loader.exec_module(g)
class Tests(unittest.TestCase):
 @classmethod
 def setUpClass(c): c.data=json.loads((ROOT/"config/logos-og.json").read_text())
 def png(self,size=(320,160)):
  b=BytesIO();Image.new("RGBA",size,(20,40,60,255)).save(b,format="PNG");return b.getvalue()
 def test_01_manifest_50(self): g.validate_manifest(self.data);self.assertEqual(len(self.data["lojas"]),50)
 def test_02_colombo_malwee_urls(self):
  d={x["slug"]:x for x in self.data["lojas"]}
  self.assertEqual(d["camisaria-colombo"]["urls_candidatas"][0],"https://cdn.lomadee.com.br/logos/6b5363cb-94b8-42ee-8938-b71a1234eb08/logo")
  self.assertEqual(d["malwee"]["urls_candidatas"][0],"https://cdn.lomadee.com.br/logos/c364d4e3-56e2-4da9-a6ea-195716da559a/logo")
 def test_03_no_mitiendanube_or_faviconv2(self):
  u=" ".join(v for x in self.data["lojas"] for v in x["urls_candidatas"]).lower();self.assertNotIn("mitiendanube",u);self.assertNotIn("faviconv2",u)
 def test_04_http_candidate_rejected(self):
  with self.assertRaisesRegex(ValueError,"URL inválida"):g.validate_manifest({"total":1,"lojas":[{"slug":"x","urls_candidatas":["http://x/a"]}]})
 def test_05_http_403(self):
  r=Mock(status_code=403,url="https://x/a",content=b"",headers={"Content-Type":"image/png"})
  with self.assertRaisesRegex(ValueError,"HTTP_403"):g.fetch_logo("https://x/a",Mock(get=Mock(return_value=r)))
 def test_06_html_svg_rejected(self):
  for mime in ("text/html","image/svg+xml"):
   r=Mock(status_code=200,url="https://x/a",content=b"<svg/>",headers={"Content-Type":mime})
   with self.assertRaisesRegex(ValueError,"MIME_NAO_PERMITIDO"):g.fetch_logo("https://x/a",Mock(get=Mock(return_value=r)))
 def test_07_http_redirect_rejected(self):
  r=Mock(status_code=200,url="http://x/a",content=self.png(),headers={"Content-Type":"image/png"})
  with self.assertRaisesRegex(ValueError,"URL_FINAL_NAO_HTTPS"):g.fetch_logo("https://x/a",Mock(get=Mock(return_value=r)))
 def test_08_square_keeps_horizontal_ratio(self):
  out=g.compose_square(Image.open(BytesIO(self.png())));self.assertEqual(out.size,(600,600));self.assertIsNotNone(out.getbbox())
 def test_09_pale_transparent_detection(self):
  self.assertTrue(g.pale_transparent(Image.new("RGBA",(80,80),(250,250,250,180))))
  self.assertFalse(g.pale_transparent(Image.new("RGB",(80,80),"white")))
if __name__=="__main__":unittest.main()
