import tempfile
import unittest
import urllib.parse
from pathlib import Path
from unittest.mock import patch
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import app
import discovery

def listing(jid, title="Senior Python Engineer", desc="Python SQL engineering", salary=100000):
    return {"id":jid,"jobTitle":title,"companyName":"Sample employer","jobGeo":"USA","url":f"https://example.com/job/{jid}","jobDescription":desc,
            "pubDate":app.now(),"salaryCurrency":"USD","annualSalaryMin":salary,"jobTypeSlugs":["full-time"],"jobLevelSlugs":["senior"]}

class DiscoveryTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.original=(app.DATA,app.DB);app.DATA=Path(self.temp.name);app.DB=app.DATA/"test.sqlite3";app.init_db()
        app.save_profile(1,{"profile_name":"Alpha engineer","first_name":"Alpha","last_name":"Applicant","skills":"Python, SQL","target_titles":"Software Engineer","resume":"Alpha real experience"})
        self.other=app.create_profile("Beta engineer")
        app.save_profile(self.other,{"profile_name":"Beta engineer","first_name":"Beta","last_name":"Applicant","skills":"Java","target_titles":"Java Developer","resume":"Beta real experience"})
    def tearDown(self):
        app.DATA,app.DB=self.original;self.temp.cleanup()
    def test_cursor_and_fresh_search_profile_binding(self):
        responses=[{"jobs":[listing(1),listing(2,desc="Python no required skill"),listing(3,desc="Python SQL hybrid")],"hasMore":True,"nextCursor":"abc"},
                   {"jobs":[listing(1),listing(4),listing(5,salary=50000)],"hasMore":False,"nextCursor":None},
                   {"jobs":[listing(1)],"hasMore":False,"nextCursor":None}]
        criteria={"roles":"Software Engineer, Database Developer","keywords":"Python, SQL","required":"SQL","excluded":"hybrid","min_salary":90000,"source":"Jobicy"}
        with patch.object(app,"fetch_json",side_effect=responses) as f:
            s=discovery.start(app,1,criteria)
            first=discovery.next_page(app,s["id"])
            self.assertEqual(len(first["jobs"]),1)
            self.assertEqual(first["jobs"][0]["profile_id"],1)
            self.assertEqual(first["jobs"][0]["matched_skills"],["Python","SQL"])
            self.assertTrue(first["has_more"])
            # Changing another profile doesn't change current session or next cursor.
            app.save_profile(self.other,{"profile_name":"Beta edited","first_name":"Beta","last_name":"Applicant","skills":"Java"})
            second=discovery.next_page(app,s["id"])
            self.assertEqual([j["source_id"] for j in second["jobs"]],["1","4"])
            self.assertFalse(second["has_more"])
            firstqs=urllib.parse.parse_qs(urllib.parse.urlsplit(f.call_args_list[0].args[0]).query)
            secondqs=urllib.parse.parse_qs(urllib.parse.urlsplit(f.call_args_list[1].args[0]).query)
            self.assertEqual(firstqs["count"],["15"])
            self.assertIn("Database Developer",firstqs["tag"][0]);self.assertIn("Python",firstqs["tag"][0])
            self.assertEqual(secondqs["cursor"],["abc"])
            self.assertEqual({k:v for k,v in secondqs.items() if k!="cursor"},firstqs)
            # Further scrolling at exhaustion doesn't call API.
            discovery.next_page(app,s["id"]);self.assertEqual(f.call_count,2)
            fresh=discovery.start(app,1,{**criteria,"new_only":True})
            self.assertNotEqual(fresh["id"],s["id"])
            r=discovery.next_page(app,fresh["id"]);self.assertEqual(r["jobs"],[])
            self.assertEqual(f.call_count,3)
            self.assertNotIn("cursor",urllib.parse.urlsplit(f.call_args_list[2].args[0]).query)
        j=second["jobs"][0]
        applied=app.prepare_application(1,j["id"],s["id"])
        self.assertEqual(applied["profile"]["profile"]["first_name"],"Alpha")
        self.assertEqual(applied["profile"]["profile_id"],1)
        with self.assertRaises(ValueError):app.prepare_application(self.other,j["id"],s["id"])
        self.assertEqual(app.read_jobs(pid=self.other),[])
        app.set_status(1,j["id"],"Saved")
        self.assertEqual(discovery.read(app,s["id"])["jobs"][0]["status"],"Saved")

    def test_jsearch_cursor_direct_and_filtering(self):
        base={"job_id":"one","job_title":"Senior Python Engineer","employer_name":"Employer","job_apply_link":"https://example.com/aggregator","job_google_link":"https://example.com/listing",
              "job_is_remote":True,"job_country":"US","job_employment_type":"FULLTIME","job_description":"Python SQL","job_posted_at_datetime_utc":app.now(),"job_min_salary":120000,"job_salary_period":"YEAR",
              "apply_options":[{"is_direct":True,"apply_link":"https://employer.example.com/apply"}]}
        fake=[{"data":{"jobs":[base,{**base,"job_id":"no","job_is_remote":False},{**base,"job_id":"gb","job_country":"GB"}],"cursor":"CUR"}},
              {"data":{"jobs":[{**base,"job_id":"two","job_google_link":"https://example.com/two","job_apply_link":"https://example.com/apply2","apply_options":[]}],"cursor":None}}]
        with patch.object(app,"config",return_value={"JSEARCH_API_KEY":"testing"}),patch.object(app,"fetch_json",side_effect=fake) as f:
            s=discovery.start(app,1,{"roles":"Senior Engineer","keywords":"","source":"JSearch","level":"senior","min_salary":100000,"posted":"today"})
            one=discovery.next_page(app,s["id"]);self.assertEqual(len(one["jobs"]),1)
            self.assertEqual(one["jobs"][0]["apply_url"],"https://employer.example.com/apply");self.assertEqual(one["jobs"][0]["apply_direct"],1)
            two=discovery.next_page(app,s["id"]);self.assertEqual(len(two["jobs"]),2);self.assertFalse(two["has_more"])
            self.assertIn("cursor=CUR",f.call_args.args[0]);self.assertIn("work_from_home=true",f.call_args.args[0]);self.assertIn("date_posted=today",f.call_args.args[0])
            self.assertEqual(two["jobs"][1]["apply_direct"],0)
    def test_multiple_profiles_isolation(self):
        with app.connect() as db:
            db.execute("INSERT INTO profile_answers(profile_id,question,answer) VALUES(1,'Describe Python','Alpha answer')")
            db.execute("INSERT INTO profile_answers(profile_id,question,answer) VALUES(?,'Describe Python','Beta answer')",(self.other,))
        self.assertEqual(app.profile_payload(1)["answers"][0]["answer"],"Alpha answer")
        self.assertEqual(app.profile_payload(self.other)["answers"][0]["answer"],"Beta answer")
        app.init_db()
        self.assertEqual(len(app.answers(1)),1)
    def test_failed_page_not_advance(self):
        s=discovery.start(app,1,{"roles":"Software Engineer","source":"Jobicy"})
        with patch.object(app,"fetch_json",side_effect=TimeoutError):
            with self.assertRaises(TimeoutError):discovery.next_page(app,s["id"])
        self.assertEqual(discovery.read(app,s["id"])["requests"],0)
        self.assertTrue(discovery.read(app,s["id"])["has_more"])

    def test_legacy_database_migration(self):
        import sqlite3,json
        app.DB=app.DATA/"legacy.sqlite3"
        with sqlite3.connect(app.DB) as c:
            c.executescript("""CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);CREATE TABLE answers(id INTEGER PRIMARY KEY,question TEXT UNIQUE NOT NULL,answer TEXT NOT NULL);CREATE TABLE jobs(id INTEGER PRIMARY KEY,source TEXT NOT NULL,source_id TEXT NOT NULL,title TEXT NOT NULL,company TEXT NOT NULL,location TEXT,url TEXT NOT NULL,description TEXT,salary TEXT,posted TEXT,fetched TEXT,status TEXT DEFAULT 'New', UNIQUE(source,source_id));CREATE TABLE drafts(id INTEGER PRIMARY KEY,job_id INTEGER,kind TEXT,text TEXT,created TEXT);""")
            c.execute("INSERT INTO settings VALUES('profile',?)",(json.dumps({"first_name":"Legacy","last_name":"Applicant","resume":"Original"}),))
            c.execute("INSERT INTO answers(question,answer) VALUES('Original question','Original answer')")
            c.execute("INSERT INTO jobs(source,source_id,title,company,url,description,status) VALUES('Manual','1','Engineer','Example','https://example.com','Python','Saved')")
            c.execute("INSERT INTO drafts(kind,text) VALUES('resume','Original draft')")
        app.init_db();app.init_db()
        self.assertEqual(app.profile()["resume"],"Original")
        self.assertEqual(app.answers()[0]["answer"],"Original answer")
        self.assertEqual(app.read_jobs()[0]["status"],"Saved")
        self.assertEqual(app.read_jobs()[0]["apply_url"],"https://example.com")
        with app.connect() as c:self.assertEqual(c.execute("SELECT profile_id FROM drafts").fetchone()[0],1)

if __name__=="__main__":unittest.main()
