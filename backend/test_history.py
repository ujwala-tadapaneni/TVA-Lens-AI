"""No remote traffic. Exercise the app against a fake Supabase HTTP service."""
import io
import json
import shutil
import time
import unittest
import uuid
import zipfile
from unittest.mock import patch

import httpx
from fastapi import HTTPException
from fastapi.testclient import TestClient
q=dict(location="Madhurawada",latitude=17.82,longitude=83.35,radius_km=1,start_year=2019,end_year=2025)
import main
client=TestClient(main.app)
from supabase_history import History, TABLE, BUCKET, timestamp

class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.rows={}
        for setting, value in [("DATA_MODE","simulated"),("CACHE_ENABLED",False)]:
            swap=patch.object(main.config,setting,value)
            swap.start()
            self.addCleanup(swap.stop)
        self.objects={}
        self.sessions={"Bearer testing-alice":str(uuid.uuid4()),"Bearer testing-bob":str(uuid.uuid4())}
        self.a={"Authorization":"Bearer testing-alice"}
        self.b={"Authorization":"Bearer testing-bob"}
        self.public=False
        self.fail_zip=False
        self.last_params={}
        db=History("https://test.supabase.co","sb_publishable_test","sb_secret_test",
                   httpx.MockTransport(self.handle))
        swap=patch.object(main,"CLOUD",db)
        swap.start()
        self.addCleanup(swap.stop)
        self.addCleanup(db.client.close)

    def handle(self,req):
        path=req.url.path
        if path=="/auth/v1/user":
            self.assertEqual(req.headers["apikey"],"sb_publishable_test")
            return httpx.Response(200,json={"id":self.sessions[req.headers["authorization"]]})
        self.assertEqual(req.headers["apikey"],"sb_secret_test")
        self.assertNotIn("authorization",req.headers)
        if path==TABLE:
            if req.method=="POST":
                row=json.loads(req.content)
                self.assertNotIn(row["analysis_id"],self.rows)
                row["created_at"]="2026-01-01T00:00:00+00:00"
                self.rows[row["analysis_id"]]=row
                return httpx.Response(201)
            params=req.url.params
            self.last_params=dict(params)
            if "owner_id" not in params:
                return httpx.Response(200,json=[])
            matches=[r for k,r in self.rows.items() if "eq."+r["owner_id"]==params["owner_id"]
                    and "eq."+k==params.get("analysis_id","eq."+k)]
            if req.method=="PATCH":
                if "status" in params:
                    matches = [r for r in matches if "eq." + r["status"] == params["status"]]
                for row in matches:
                    row.update(json.loads(req.content))
            start=int(params.get("offset",0))
            return httpx.Response(200,json=matches[start:start+int(params.get("limit",10))])
        if path=="/storage/v1/bucket/"+BUCKET:
            return httpx.Response(200,json={"public":self.public})
        if path.startswith("/storage/v1/object/"):
            name=path.split(BUCKET+"/")[1]
            if req.method=="POST":
                if self.fail_zip and name.endswith(".zip"):
                    return httpx.Response(413)
                self.objects[name]=req.content
                return httpx.Response(200,json={"Key":name})
            return httpx.Response(200,content=self.objects[name])
        raise AssertionError(path)

    def run_job(self,payload=q):
        res=client.post("/api/analyze",json=payload,headers=self.a)
        self.assertEqual(res.status_code,202,res.text)
        i=res.json()["analysis_id"]
        self.addCleanup(shutil.rmtree,main.DATA_DIR/i,True)
        for _ in range(200):
            status=client.get("/api/status/"+i,headers=self.a).json()["status"]
            if status!="processing":
                return i,status
            time.sleep(.04)
        raise TimeoutError

    def test_cold_reopen_and_isolation(self):
        self.assertEqual(client.get("/api/history").status_code,401)
        self.assertEqual(client.post("/api/analyze",json=q).status_code,401)
        i,status=self.run_job()
        self.assertEqual(status,"completed")
        row=self.rows[i]
        self.assertEqual(row["request_data"]["radius_km"],1)
        self.assertEqual(row["validation"]["status"],"pending")
        self.assertTrue(self.objects[row["report_path"]].startswith(b"%PDF"))
        shutil.rmtree(main.DATA_DIR/i)
        for url in ["results/","report/","layers/","status/"]:
            self.assertEqual(client.get("/api/"+url+i,headers=self.b).status_code,404)
        self.assertEqual(client.get("/outputs/"+i+"/before.png",headers=self.b).status_code,404)
        self.assertEqual(client.post("/api/chat",json={"analysis_id":i,"message":"water"},headers=self.b).status_code,404)
        self.assertEqual(client.get("/api/history",headers=self.b).json()["analyses"],[])
        self.assertEqual(client.get("/api/report/"+i,headers=self.a).content,self.objects[row["report_path"]])
        self.assertEqual(client.get("/api/history/"+i,headers=self.a).json()["analysis_id"],i)
        self.assertFalse((main.DATA_DIR/i).exists())
        self.assertEqual(client.get("/api/results/"+i,headers=self.a).json()["analysis_id"],i)
        self.assertTrue(client.get("/outputs/"+i+"/before.png",headers=self.a).content.startswith(b"\x89PNG"))
        self.assertTrue(client.get(f"/api/pixel/{i}?lat=17.82&lon=83.35",headers=self.a).json()["valid"])
        blob=client.get("/api/history/"+i+"/archive",headers=self.a).content
        self.assertIn("pixels.npz",zipfile.ZipFile(io.BytesIO(blob)).namelist())

    def test_private_validation_template(self):
        key, _ = self.run_job()
        url = f"/api/validation/{key}/template"
        self.assertEqual(client.get(url).status_code, 401)
        self.assertEqual(client.get(url, headers=self.b).status_code, 404)
        shutil.rmtree(main.DATA_DIR / key)
        template = client.get(url, headers=self.a)
        self.assertEqual(template.status_code, 200)
        self.assertIn("reference_changed", template.text.splitlines()[0])

    def test_history_filters_and_health(self):
        i,_=self.run_job()
        response=client.get(
            "/api/history?search=Madhurawada&status=completed&year=2019&mode=simulated&selection_type=radius",
            headers=self.a,
        )
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()["analyses"][0]["analysis_id"],i)
        self.assertEqual(self.last_params["status"],"eq.completed")
        self.assertEqual(self.last_params["mode"],"eq.simulated")
        self.assertEqual(self.last_params["request_data->>start_year"],"eq.2019")
        self.assertEqual(self.last_params["request_data->>selection_type"],"eq.radius")
        health=client.get("/api/health").json()
        self.assertTrue(health["supabase_configured"])
        self.assertTrue(health["database_connected"])
        self.assertTrue(health["storage_connected"])

    def test_missing_secret_fails_closed(self):
        db=History("https://test.supabase.co","sb_publishable_test","")
        self.assertEqual(
            db.check_connection(),
            {"database_connected":False,"storage_connected":False},
        )
        with self.assertRaises(HTTPException) as caught:
            db.call("GET",TABLE)
        self.assertEqual(caught.exception.status_code,503)
        db.client.close()

    def test_repeat_and_polygon(self):
        i,_=self.run_job()
        j,_=self.run_job()
        self.assertRegex(i,r"^[0-9a-f]{32}$")
        self.assertRegex(j,r"^[0-9a-f]{32}$")
        self.assertNotEqual(i,j)
        geo={"type":"Polygon","coordinates":[[[83.34,17.81],[83.35,17.81],[83.35,17.82],[83.34,17.81]]]}
        k,_=self.run_job(dict(q,radius_km=None,geometry=geo))
        self.assertEqual(self.rows[k]["request_data"]["geometry"],geo)
        self.assertEqual(client.get("/api/history?limit=2",headers=self.a).json()["next_offset"],2)
        self.assertEqual(len(self.objects),6)

    def test_fail_closed_on_public_bucket(self):
        self.public=True
        with self.assertLogs(level="ERROR"):
            i,status=self.run_job()
        self.assertEqual(status,"failed")
        self.assertEqual(self.objects,{})
        self.assertEqual(client.get("/api/report/"+i,headers=self.a).status_code,409)

    def test_backfill(self):
        from import_local import backfill
        i,_=self.run_job()
        k=backfill(main.CLOUD,self.sessions['Bearer testing-alice'],main.DATA_DIR/i)
        self.addCleanup(shutil.rmtree,main.DATA_DIR/k,True)
        self.assertNotEqual(i,k)
        row=self.rows[k]
        self.assertEqual(row["results"]["imported_from"],i)
        self.assertIn(k,row["layers"]["layers"]["before"]["url"])
        self.assertEqual(client.get("/api/results/"+k,headers=self.a).json()["analysis_id"],k)
        self.assertEqual(client.get("/api/results/"+k,headers=self.b).status_code,404)

    def test_timeline_revision(self):
        i,_=self.run_job()
        path=self.rows[i]["archive_path"]
        r=client.post("/api/timeline/"+i,json={"years":[2019,2025]},headers=self.a)
        self.assertEqual(r.status_code,200,r.text)
        self.assertNotEqual(self.rows[i]["archive_path"],path)
        self.assertIn(path,self.objects)
        shutil.rmtree(main.DATA_DIR/i)
        self.assertEqual(client.get("/api/timeline/"+i,headers=self.a).json(),r.json())

    def test_earth_engine_denial_is_preserved_without_provider_details(self):
        denied = {"connected": False, "error": {"category": "permission_denied", "message": "private upstream text"}}
        with patch.object(main.config, "DATA_MODE", "earthengine"), patch.object(
            main.ee_service, "check_earth_engine_access", return_value=denied
        ), self.assertLogs(level="ERROR"):
            i, status = self.run_job()
        self.assertEqual(status, "failed")
        self.assertFalse(self.objects)
        message = self.rows[i]["error_message"]
        self.assertIn("Earth Engine", message)
        self.assertNotIn("private upstream text", message)
        self.assertEqual(client.get("/api/status/" + i, headers=self.a).json()["error"], message)

    def test_poll_during_worker_handoff(self):
        key = uuid.uuid4().hex
        owner = self.sessions[self.a["Authorization"]]
        main.CLOUD.create(owner, key, q, "earthengine")
        self.rows[key]["created_at"] = timestamp()
        url = "/api/status/" + key
        self.assertEqual(client.get(url, headers=self.a).json()["status"], "processing")
        self.assertEqual(self.rows[key]["status"], "processing")
        self.rows[key]["status"] = "completed"
        main.CLOUD.failed(owner, key)
        self.assertEqual(client.get(url, headers=self.a).json()["status"], "completed")

    def test_abandoned_job_expires(self):
        key = uuid.uuid4().hex
        main.CLOUD.create(self.sessions[self.a["Authorization"]], key, q, "earthengine")
        self.rows[key]["created_at"] = "2000-01-01T00:00:00+00:00"
        self.assertEqual(client.get("/api/status/" + key, headers=self.a).json()["status"], "failed")

    def test_partial_upload(self):
        self.fail_zip=True
        with self.assertLogs(level="ERROR"):
            i,status=self.run_job()
        self.assertEqual(status,"failed")
        self.assertIn("could not be generated or saved", self.rows[i]["error_message"])
        self.assertEqual(len(self.objects),1)
        self.assertEqual(client.get("/api/report/"+i,headers=self.a).status_code,409)
        self.assertEqual(client.get("/api/results/"+i,headers=self.a).status_code,409)

    def test_integrity(self):
        i,_=self.run_job()
        self.objects[self.rows[i]["report_path"]]=b"broken"
        self.assertEqual(client.get("/api/report/"+i,headers=self.a).status_code,502)
