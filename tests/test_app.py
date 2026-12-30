import base64
import importlib.util
import io
import json
import os
import tempfile
import threading
import unittest
import urllib.request
import urllib.error
import zipfile
from pathlib import Path
from unittest.mock import patch
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import app

class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.org=(app.DATA,app.DB)
        app.DATA=Path(self.temp.name);app.DB=app.DATA/"test.sqlite3";app.init_db()
    def tearDown(self):
        app.DATA,app.DB=self.org
        self.temp.cleanup()
    def test_jobicy(self):
        fake={"jobs":[{"id":10,"jobTitle":"Senior Python Engineer","companyName":"Example Company","jobGeo":"USA","url":"https://example.com/jobs/10","jobDescription":"<p>Python &amp; SQL</p>"}]}
        with patch.object(app,"fetch_json",return_value=fake) as f:
            rows=list(app.jobicy_jobs("python"))
        self.assertIn("geo=usa",f.call_args.args[0]);self.assertEqual(rows[0]["description"],"Python & SQL")
        self.assertEqual(app.store_jobs(rows),1);self.assertEqual(app.store_jobs(rows),0)
        with app.connect() as c: jid=c.execute("SELECT id FROM jobs").fetchone()[0]
        app.set_status(1,jid,"New")
        self.assertEqual(len(app.read_jobs("python")),1);self.assertEqual(app.read_jobs("java"),[])
    def test_jsearch_filters(self):
        base={"job_id":"a","job_title":"Developer","employer_name":"Example","job_apply_link":"https://example.com/role",
              "job_is_remote":True,"job_country":"US","job_employment_type":"FULLTIME","job_description":"Python role"}
        fake={"data":[base,{**base,"job_id":"b","job_is_remote":False},{**base,"job_id":"c","job_country":"GB"},{**base,"job_id":"d","job_employment_type":"PARTTIME"}]}
        with patch.object(app,"config",return_value={"JSEARCH_API_KEY":"test"}),patch.object(app,"fetch_json",return_value=fake):
            self.assertEqual([x["source_id"] for x in app.jsearch_jobs("python",1)],["a"])
    def test_docx_roundtrip(self):
        content="SUMMARY\nExperienced Python developer.\nSoftware & testing"
        result=app.make_docx(content)
        self.assertEqual(app.docx_text(result),content)
        self.assertTrue(zipfile.is_zipfile(io.BytesIO(result)))
    def test_ai_mock(self):
        mock={"status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":"Draft"}]}]}
        with patch.object(app,"config",return_value={"OPENAI_API_KEY":"test"}),patch.object(app,"fetch_json",return_value=mock) as f:
            self.assertEqual(app.ai_request("instructions","input"),"Draft")
            self.assertEqual(f.call_args.args[2]["store"],False)
    def test_local_http(self):
        original=app.PORT
        server=app.ThreadingHTTPServer(("127.0.0.1",0),app.Handler);app.PORT=server.server_address[1]
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        base=f"http://127.0.0.1:{app.PORT}"
        def req(path,data=None,auth=True):
            h={"Content-Type":"application/json"}
            if auth:h["X-Workspace-Token"]=app.TOKEN
            r=urllib.request.Request(base+path,headers=h,data=json.dumps(data).encode() if data is not None else None)
            with urllib.request.urlopen(r,timeout=3) as res:return res.read()
        try:
            self.assertIn(b"Remote Role Studio",req("/",auth=False))
            with self.assertRaises(urllib.error.HTTPError) as e:req("/api/profile",auth=False)
            self.assertEqual(e.exception.code,403)
            self.assertEqual(json.loads(req("/api/profile"))["profile"]["first_name"],"")
            req("/api/profile",{"profile_name":"First applicant","first_name":"Example","last_name":"Applicant","resume":"Verified example"})
            self.assertEqual(json.loads(req("/api/profile"))["profile"]["first_name"],"Example")
            with self.assertRaises(urllib.error.HTTPError):req("/api/answer",{"question":"Do you require sponsorship?","answer":"example"})
            req("/api/answer",{"question":"Describe your Python work","answer":"Example approved answer"})
            self.assertEqual(len(json.loads(req("/api/profile"))["answers"]),1)
            req("/api/job/add",{"title":"Engineer","company":"Example","url":"https://example.com/jobs/2","description":"Python","remote_confirmed":True})
            jobs=json.loads(req("/api/jobs"))["jobs"]
            self.assertEqual(len(jobs),1)
            req("/api/job/status",{"id":jobs[0]["id"],"status":"Saved"})
            self.assertEqual(json.loads(req("/api/jobs?status=Saved"))["jobs"][0]["status"],"Saved")
            other=json.loads(req("/api/profile/create",{"name":"Second applicant"}))["id"]
            req("/api/profile",{"profile_id":other,"profile_name":"Second applicant","first_name":"Second","last_name":"Applicant"})
            import datetime as dt
            fixture={"jobs":[{"id":11,"jobTitle":"Engineer","companyName":"Sample","jobGeo":"USA","url":"https://example.com/jobs/11","jobDescription":"Python and SQL","pubDate":app.now()}],"hasMore":False,"nextCursor":None}
            started=json.loads(req("/api/search/start",{"profile_id":other,"criteria":{"roles":"Engineer","source":"Jobicy","posted":"all"}}))
            with patch.object(app,"fetch_json",return_value=fixture):
                result=json.loads(req("/api/search/next",{"id":started["id"]}))
            self.assertEqual(result["profile_id"],other)
            jid=result["jobs"][0]["id"]
            with self.assertRaises(urllib.error.HTTPError):
                req("/api/apply/prepare",{"profile_id":1,"job_id":jid,"search_id":started["id"]})
            context=json.loads(req("/api/apply/prepare",{"profile_id":other,"job_id":jid,"search_id":started["id"]}))
            self.assertEqual(context["profile"]["profile"]["first_name"],"Second")
            self.assertEqual(json.loads(req("/api/search?id="+started["id"]))["jobs"][0]["id"],jid)

            d=req("/api/export/docx",{"text":"Example resume"})
            self.assertEqual(app.docx_text(d),"Example resume")
            self.assertEqual(json.loads(req("/api/resume/import",{"base64":base64.b64encode(d).decode()}))["text"],"Example resume")
            self.assertIn(b"synthetic form",req("/test-form.html",auth=False))
        finally:
            server.shutdown();server.server_close();app.PORT=original

if __name__=="__main__":unittest.main()
