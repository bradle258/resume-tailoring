"""Profile-scoped cursor-based discovery. External requests use fixed provider URLs."""
import datetime as dt
import html
import json
import re
import secrets
import threading
import urllib.parse

LOCK = threading.Lock()
PAGE_SIZE = 15
MAX_REQUESTS = 24

def terms(value, limit=8):
    if not isinstance(value,str): return []
    return list(dict.fromkeys(t.strip()[:80] for t in re.split(r"[,\n;]+",value) if len(t.strip())>=2))[:limit]

def validate_criteria(raw, p):
    src=raw.get("source","Jobicy")
    if src not in ("Jobicy","JSearch","Both"): raise ValueError("Unknown source.")
    roles=terms(raw.get("roles",p.get("target_titles","")))
    keywords=terms(raw.get("keywords",p.get("skills","")))
    query=list(dict.fromkeys(roles+keywords))[:8]
    if not query: raise ValueError("Enter at least one target title or search keyword.")
    level=raw.get("level","")
    if level not in ("","entry-level","junior","midweight","senior","director"): raise ValueError("Invalid experience level.")
    employment=raw.get("employment","full-time")
    if employment not in ("","full-time","contract","part-time","internship"):raise ValueError("Invalid employment type.")
    industry=raw.get("industry","engineering")
    if industry not in ("","engineering","data-science","design","product","marketing","supporting"):raise ValueError("Invalid industry.")
    posted=raw.get("posted","week")
    if posted not in ("all","today","3days","week","month"):raise ValueError("Invalid posting date.")
    salary=int(raw.get("min_salary") or 0)
    if salary<0 or salary>10_000_000:raise ValueError("Invalid minimum annual salary.")
    order=raw.get("order","newest")
    if order not in ("newest","match"):raise ValueError("Invalid ordering.")
    return {"source":src,"roles":roles,"keywords":keywords,"queries":query,"required":terms(raw.get("required",""),12),"excluded":terms(raw.get("excluded",""),12),
            "companies":terms(raw.get("companies",""),10),"level":level,"employment":employment,"industry":industry,"posted":posted,"min_salary":salary,"order":order,"new_only":raw.get("new_only") is True}

def make_lanes(c):
    lanes=[]
    if c["source"] in ("Jobicy","Both"):
        # The API limits tag to 140 characters. Split OR alternatives into bounded lanes.
        groups=[];group=[]
        for t in c["queries"]:
            if group and len(",".join(group+[t]))>140:
                groups.append(group);group=[]
            group.append(t)
        if group:groups.append(group)
        for g in groups:lanes.append({"provider":"Jobicy","query":",".join(g),"cursor":None,"done":False})
    if c["source"] in ("JSearch","Both"):
        for q in c["queries"]:
            lanes.append({"provider":"JSearch","query":q,"cursor":None,"done":False})
    return lanes

def normalized_employment(t):
    return {"fulltime":"full-time","full-time":"full-time","contractor":"contract","contract":"contract","parttime":"part-time","part-time":"part-time","intern":"internship","internship":"internship"}.get(str(t or "").lower().replace("_","").replace(" ",""),"")

def positive_number(v):
    try:
        n=float(v)
        return n if 0<n<100_000_000 else None
    except (TypeError,ValueError):return None

def clean_description(value):
    text=str(value or "")
    text=re.sub(r"<(?:script|style)\b[^>]*>.*?</(?:script|style)>","",text,flags=re.I|re.S)
    text=re.sub(r"<li\b[^>]*>","\n• ",text,flags=re.I)
    text=re.sub(r"<(?:br\s*/?|/p|/div|/li|/h[1-6]|/ul|/ol)\s*>","\n",text,flags=re.I)
    text=re.sub(r"<[^>]+>","",text)
    text=html.unescape(text)
    return "\n".join(line.strip() for line in text.splitlines() if line.strip())

def fetch_lane(a,lane,c):
    provider=lane["provider"]
    if provider=="Jobicy":
        params={"count":PAGE_SIZE,"geo":"usa","tag":lane["query"],"order":c["order"]}
        for k in ("level","industry"):
            if c[k]:params[k]=c[k]
        if c["employment"]:params["type"]=c["employment"]
        if lane["cursor"]:params["cursor"]=lane["cursor"]
        raw=a.fetch_json("https://jobicy.com/api/jobs?"+urllib.parse.urlencode(params))
        if raw.get("success") is False:raise ValueError("Jobicy rejected the search: "+str(raw.get("error","Check the filters."))[:200])
        jobs=[]
        for j in raw.get("jobs",[]):
            if not isinstance(j,dict):continue
            jid=j.get("id");url=a.safe_url(j.get("url"))
            if jid is None or not url:continue
            currency=str(j.get("salaryCurrency") or "").upper()
            mn=positive_number(j.get("annualSalaryMin"));mx=positive_number(j.get("annualSalaryMax"))
            salary=(f"{currency} {mn:,.0f}"+(f"–{mx:,.0f}" if mx and mx!=mn else "")+"/year") if mn else ""
            jt=j.get("jobTypeSlugs") or j.get("jobType") or []
            if isinstance(jt,str):jt=[jt]
            levels=j.get("jobLevelSlugs") or j.get("jobLevel") or []
            if isinstance(levels,str):levels=[levels]
            jobs.append(dict(source="Jobicy",source_id=str(jid),title=a.clean(j.get("jobTitle")),company=a.clean(j.get("companyName")),
                       location=a.clean(j.get("jobGeo")) or "US eligible (verify)",url=url,apply_url=url,apply_direct=0,publisher="Jobicy",description=clean_description(j.get("jobDescription") or j.get("jobExcerpt")),salary=salary,posted=str(j.get("pubDate") or ""),
                       employment=", ".join(normalized_employment(v) or str(v) for v in jt),level=", ".join(str(v) for v in levels),salary_min=mn if currency=="USD" else None,salary_max=mx if currency=="USD" else None))
        return jobs,raw.get("nextCursor") if raw.get("hasMore") is not False else None
    key=a.config().get("JSEARCH_API_KEY")
    if not key:raise ValueError("Set JSEARCH_API_KEY in .env before selecting JSearch or Both.")
    query=lane["query"]+" remote jobs in United States"
    if c["industry"] and c["industry"]!="engineering":query+=" "+c["industry"].replace("-"," ")
    params={"query":query,"country":"us","num_pages":1,"work_from_home":"true","date_posted":c["posted"]}
    et={"full-time":"FULLTIME","part-time":"PARTTIME","contract":"CONTRACTOR","internship":"INTERN"}.get(c["employment"])
    if et:params["employment_types"]=et
    if lane["cursor"]:params["cursor"]=lane["cursor"]
    raw=a.fetch_json("https://api.openwebninja.com/jsearch/search-v2?"+urllib.parse.urlencode(params),{"x-api-key":key})
    data=raw.get("data",[])
    if raw.get("status") in ("ERROR","error"):raise ValueError("JSearch rejected the search.")
    rows=data.get("jobs",[]) if isinstance(data,dict) else data
    cursor=data.get("cursor") if isinstance(data,dict) else None
    jobs=[]
    for j in rows:
        if not isinstance(j,dict) or j.get("job_is_remote") is not True:continue
        country=str(j.get("job_country") or "").lower().replace(".","")
        if country not in ("us","usa","united states","united states of america"):continue
        typ=normalized_employment(j.get("job_employment_type"))
        if c["employment"] and typ and typ!=c["employment"]:continue
        jid=j.get("job_id");url=a.safe_url(j.get("job_google_link")) or a.safe_url(j.get("job_apply_link"))
        if not jid or not url:continue
        direct=""
        for opt in j.get("apply_options") or []:
            if isinstance(opt,dict) and opt.get("is_direct") is True:
                direct=a.safe_url(opt.get("apply_link"))
                if direct:break
        if not direct and j.get("job_apply_is_direct") is True:direct=a.safe_url(j.get("job_apply_link"))
        apply_url=direct or a.safe_url(j.get("job_apply_link")) or url
        period=str(j.get("job_salary_period") or "").upper()
        salary_min=positive_number(j.get("job_min_salary")) if period in ("YEAR","YEARLY","ANNUAL") else None
        salary_max=positive_number(j.get("job_max_salary")) if period in ("YEAR","YEARLY","ANNUAL") else None
        salary=a.clean(j.get("job_salary"))
        if not salary and salary_min:salary=f"${salary_min:,.0f}"+(f"–${salary_max:,.0f}" if salary_max and salary_max!=salary_min else "")+"/year"
        jobs.append(dict(source="JSearch",source_id=str(jid),title=a.clean(j.get("job_title")),company=a.clean(j.get("employer_name")),location="Remote · US (verify state eligibility)",url=url,apply_url=apply_url,apply_direct=int(bool(direct)),publisher=a.clean(j.get("job_publisher")) or "JSearch",description=clean_description(j.get("job_description")),salary=salary,
                         posted=str(j.get("job_posted_at_datetime_utc") or ""),employment=typ,level="",salary_min=salary_min,salary_max=salary_max))
    return jobs,cursor

def skill_matches(job,p):
    skills=terms(p.get("skills",""),30)
    text=(job["title"]+" "+job["description"]).lower()
    return [s for s in skills if keyword_match(s,text)]

def keyword_match(term,text):
    # Preserve punctuation for C++, C#, .NET. Avoid "Java" matching "JavaScript".
    return bool(re.search(r"(?<![\w])"+re.escape(term.lower())+r"(?![\w])",text.lower()))

def passes(job,c):
    body=(job["title"]+" "+job["description"]+" "+job["company"]).lower()
    if c["required"] and not all(keyword_match(t,body) for t in c["required"]):return False
    if any(keyword_match(t,body) for t in c["excluded"]):return False
    if c["companies"] and not any(keyword_match(t,job["company"]) for t in c["companies"]):return False
    if c["min_salary"] and (job.get("salary_min") is None or job["salary_min"]<c["min_salary"]):return False
    age={"today":1,"3days":3,"week":7,"month":30}.get(c["posted"])
    if age:
        try:
            stamp=dt.datetime.fromisoformat(job["posted"].replace("Z","+00:00"))
            if stamp.tzinfo is None:stamp=stamp.replace(tzinfo=dt.timezone.utc)
            if stamp < dt.datetime.now(dt.timezone.utc)-dt.timedelta(days=age):return False
        except (TypeError,ValueError):return False
    if c["level"] and job["source"]=="JSearch":
        patterns={"entry-level":r"entry.level|graduate|\bjunior\b|\bassociate\b","junior":r"\bjunior\b|\bassociate\b|\bjr\b","midweight":r"\bmid.level\b|\bmidweight\b|\bintermediate\b|\bii\b","senior":r"\bsenior\b|\bsr\b|\bstaff\b|\bprincipal\b|\blead\b","director":r"\bdirector\b|\bhead of\b"}
        if not re.search(patterns[c["level"]],job["title"],re.I):return False
    return True

def start(a, pid, raw):
    p=a.profile(pid);c=validate_criteria(raw,p)
    if c["source"] in ("JSearch","Both") and not a.config().get("JSEARCH_API_KEY"):raise ValueError("Configure a JSearch API key first, or use free Jobicy.")
    sid=secrets.token_urlsafe(18)
    state={"lanes":make_lanes(c),"index":0,"requests":0}
    with a.connect() as db:db.execute("INSERT INTO search_sessions(id,profile_id,criteria,state,created) VALUES(?,?,?,?,?)",(sid,pid,json.dumps(c),json.dumps(state),a.now()))
    return read(a,sid)

def _session(a,sid):
    with a.connect() as db:
        r=db.execute("SELECT * FROM search_sessions WHERE id=?",(sid,)).fetchone()
    if not r:raise ValueError("Search session not found. Start a new search.")
    return dict(r)

def read(a,sid):
    s=_session(a,sid);state=json.loads(s["state"]);c=json.loads(s["criteria"])
    p=a.profile(s["profile_id"])
    with a.connect() as db:
        rows=[dict(x) for x in db.execute("""SELECT jobs.*, COALESCE(profile_jobs.status,'New') AS profile_status
          FROM search_results JOIN jobs ON jobs.id=search_results.job_id
          LEFT JOIN profile_jobs ON profile_jobs.job_id=jobs.id AND profile_jobs.profile_id=?
          WHERE search_results.session_id=? ORDER BY search_results.position""",(s["profile_id"],sid))]
    for j in rows:
        j["status"]=j.pop("profile_status");j["matched_skills"]=skill_matches(j,p);j["profile_id"]=s["profile_id"];j["search_id"]=sid
    return {"id":sid,"profile_id":s["profile_id"],"profile_name":p["profile_name"],"criteria":c,"jobs":rows,
            "requests":state["requests"],"has_more":state["requests"]<MAX_REQUESTS and any(not l["done"] for l in state["lanes"]),
            "request_cap":MAX_REQUESTS}

def next_page(a,sid):
    with LOCK:
        s=_session(a,sid);c=json.loads(s["criteria"]);state=json.loads(s["state"])
        if state["requests"]>=MAX_REQUESTS or not any(not l["done"] for l in state["lanes"]):return read(a,sid)
        lanes=state["lanes"]
        for n in range(len(lanes)):
            i=(state["index"]+n)%len(lanes)
            if not lanes[i]["done"]:break
        lane=lanes[i];old=lane["cursor"]
        rows,cursor=fetch_lane(a,lane,c)
        lane["cursor"]=cursor;lane["done"]=not cursor or cursor==old
        state["requests"]+=1;state["index"]=(i+1)%len(lanes)
        # Store provider data and bind visible results to the case-specific search profile.
        accepted=[r for r in rows if r["title"] and r["company"] and passes(r,c)]
        a.store_jobs(accepted)
        added=0
        with a.connect() as db:
            for r in accepted:
                j=db.execute("SELECT id FROM jobs WHERE source=? AND source_id=?",(r["source"],r["source_id"])).fetchone()
                if not j:j=db.execute("SELECT id FROM jobs WHERE url=?",(r["url"],)).fetchone()
                if not j:continue
                jid=j["id"]
                seen=db.execute("SELECT 1 FROM search_seen WHERE profile_id=? AND job_id=?",(s["profile_id"],jid)).fetchone()
                current=db.execute("SELECT 1 FROM search_results WHERE session_id=? AND job_id=?",(sid,jid)).fetchone()
                if current or (c["new_only"] and seen):continue
                db.execute("INSERT INTO search_results(session_id,job_id) VALUES(?,?)",(sid,jid))
                db.execute("INSERT OR IGNORE INTO search_seen(profile_id,job_id) VALUES(?,?)",(s["profile_id"],jid));added+=1
            db.execute("UPDATE search_sessions SET state=? WHERE id=?",(json.dumps(state),sid))
        out=read(a,sid);out.update(received=len(rows),added=added,provider=lane["provider"])
        return out
