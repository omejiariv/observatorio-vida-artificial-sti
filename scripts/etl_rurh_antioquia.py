#!/usr/bin/env python3
"""
ETL Semestral Oficial RURH / SIRH Antioquia -> Supabase (PostGIS)
Compartido por: Observatorio de Seguridad Territorial Integral + SIHCLI-POTER
"""
import argparse
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import ssl
import urllib.request
from datetime import date, datetime, timezone

try:
    from pyproj import Transformer
except ImportError:
    print("[ERROR] Instala pyproj primero: pip install pyproj", file=sys.stderr)
    sys.exit(1)

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

D = chr(36)
SOCRATA_BASE = "https://www.datos.gov.co/resource"
BBOX_ANT = {"lat_min": 5.30, "lat_max": 9.00, "lon_min": -77.30, "lon_max": -73.75}

T_3116 = Transformer.from_crs("EPSG:3116", "EPSG:4326", always_xy=True)
T_9377 = Transformer.from_crs("EPSG:9377", "EPSG:4326", always_xy=True)
TODAY = date.today()


def to_float(val, default=0.0):
    if val is None:
        return default
    s = str(val).strip()
    if not s or s.lower() in ("null", "none", "nan", "sin dato", "sin informacion", "no registrado"):
        return default
    if "," in s:
        parts = s.split(",")
        if "." in s or len(parts) > 2 or (len(parts) == 2 and len(parts[1]) == 3 and parts[0].lstrip("-").isdigit() and parts[1].isdigit() and abs(int(parts[0])) >= 1):
            s = s.replace(",", "")
        else:
            s = s.replace(",", ".")
    try:
        v = float(s)
        return v if v == v else default
    except Exception:
        return default


def parse_date_iso(val):
    if not val:
        return None
    s = str(val).strip()
    if not s or s.lower() in ("null", "none", "nan", "sin dato", "sin informacion"):
        return None
    cand = None
    m = re.match(r"^(\d{4}-\d{2}-\d{2})", s)
    if m:
        cand = m.group(1)
    else:
        for fmt in ("%Y %b %d %I:%M:%S %p", "%d/%m/%Y", "%Y/%m/%d", "%Y-%m-%d %H:%M:%S"):
            try:
                cand = datetime.strptime(s, fmt).strftime("%Y-%m-%d")
                break
            except Exception:
                pass
    if not cand:
        return None
    try:
        dt = datetime.strptime(cand, "%Y-%m-%d").date()
        if 1950 <= dt.year <= 2150:
            return dt.isoformat()
    except Exception:
        pass
    return None


def norm_text(val, default=""):
    if val is None:
        return default
    s = re.sub(r"\s+", " ", str(val)).strip()
    return s if s else default


def make_id(*parts):
    raw = "|".join(norm_text(p).upper() for p in parts)
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:24]


def in_antioquia(lon, lat):
    if lon is None or lat is None:
        return False
    return (BBOX_ANT["lon_min"] <= lon <= BBOX_ANT["lon_max"]) and (BBOX_ANT["lat_min"] <= lat <= BBOX_ANT["lat_max"])


def reproj_planar(x_val, y_val):
    x = to_float(x_val, None)
    y = to_float(y_val, None)
    if x is None or y is None or x == 0 or y == 0:
        return None, None, "sin_coord"
    if -82 <= x <= -65 and -5 <= y <= 14:
        return round(x, 6), round(y, 6), "EPSG:4326"
    if 650000 <= x <= 1150000 and 950000 <= y <= 1550000:
        lon, lat = T_3116.transform(x, y)
        return round(lon, 6), round(lat, 6), "EPSG:3116"
    if 4300000 <= x <= 5200000 and 1950000 <= y <= 2750000:
        lon, lat = T_9377.transform(x, y)
        return round(lon, 6), round(lat, 6), "EPSG:9377"
    return None, None, "crs_desconocido"


def dms_to_dd(deg, mins, secs, is_lon=False):
    g = to_float(deg, None)
    if g is None:
        return None
    m = abs(to_float(mins, 0.0))
    s = abs(to_float(secs, 0.0))
    if m >= 60 or s >= 60:
        return None
    val = abs(g) + m / 60.0 + s / 3600.0
    if is_lon:
        return round(-val, 6)
    sign = -1.0 if g < 0 else 1.0
    return round(sign * val, 6)


def socrata_fetch_all(dataset_id, where_clause=None, page_size=5000):
    rows = []
    offset = 0
    while True:
        params = {D + "limit": str(page_size), D + "offset": str(offset)}
        if where_clause:
            params[D + "where"] = where_clause
        url = f"{SOCRATA_BASE}/{dataset_id}.json?" + urllib.parse.urlencode(params)
        req = urllib.request.Request(url, headers={"User-Agent": "Observatorio-SIHCLI-ETL/6.9"})
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=45) as r:
                    batch = json.loads(r.read().decode("utf-8", errors="replace"))
                break
            except Exception as exc:
                if attempt == 2:
                    raise RuntimeError(f"Error descargando {dataset_id} offset={offset}: {exc}")
                time.sleep(2 * (attempt + 1))
        if not batch:
            break
        rows.extend(batch)
        if len(batch) < page_size:
            break
        offset += page_size
    return rows


def classify_concesion(rec):
    est = norm_text(rec.get("estado")).lower()
    uso = norm_text(rec.get("uso_principal")).lower()
    q = to_float(rec.get("q_lps"), 0.0)
    vig_fin = rec.get("vigencia_fin")
    es_vig = True
    if vig_fin:
        try:
            es_vig = datetime.strptime(vig_fin, "%Y-%m-%d").date() >= TODAY
        except Exception:
            es_vig = True

    rec["es_vigente"] = es_vig and (not est.startswith("archiv"))

    if est.startswith("archiv"):
        return "archivado", "Expediente archivado / no vigente", 0.0
    if not es_vig:
        return "vencido", f"Vigencia final vencida ({vig_fin})", 0.0
    if not in_antioquia(rec.get("lon"), rec.get("lat")):
        return "cuarentena", "Coordenada ausente o fuera de Antioquia", 0.0

    q_ene = to_float(rec.get("q_ene_lps"), 0.0)
    q_acu = to_float(rec.get("q_acu_lps"), 0.0)
    q_cons_dir = (
        to_float(rec.get("q_dom_lps"), 0.0) +
        to_float(rec.get("q_pec_lps"), 0.0) +
        to_float(rec.get("q_agr_lps"), 0.0) +
        to_float(rec.get("q_ind_lps"), 0.0) +
        to_float(rec.get("q_min_lps"), 0.0)
    )

    if rec.get("origen_fuente") == "CORANTIOQUIA_3gcd" and q > 0:
        if q_ene >= 0.80 * q:
            return "no_consuntivo", "Generacion de energia (retorno ~100%)", 0.0
        if q_acu >= 0.80 * q:
            return "no_consuntivo", "Acuicultura flujo continuo (5% consuntivo neto)", 0.05
        if q_ene > 0 and q_cons_dir > 0:
            frac = max(0.0, min(1.0, (q_cons_dir + q_acu * 0.05) / q))
            return "consuntivo", "Uso mixto (ponderado por fraccion consuntiva)", round(frac, 4)
        return "consuntivo", "Vigente consuntivo (Corantioquia oficial)", 1.0

    fuente_up = norm_text(rec.get("fuente")).upper()
    if q >= 3000.0 or ("EMBALSE" in fuente_up and q >= 1000.0):
        return "no_consuntivo", "Gran aprovechamiento SIRH (>=3.000 L/s o embalse hidroelectrico)", 0.0
    if "generaci" in uso or "energ" in uso or "hidroel" in uso:
        return "no_consuntivo", "Generacion de energia intra-cuenca", 0.0
    if "acuic" in uso or "piscic" in uso:
        return "no_consuntivo", "Acuicola flujo continuo (5% consuntivo)", 0.05
    if "ariete" in uso or "recrea" in uso:
        return "no_consuntivo", "Ariete o recreativo (10% consuntivo)", 0.10
    return "consuntivo", "Vigente consuntivo (SIRH oficial)", 1.0


def process_corantioquia_3gcd(raw_rows, lote):
    out = {}
    for r in raw_rows:
        exp = norm_text(r.get("expediente") or r.get("Expediente"))
        fuente = norm_text(r.get("fuente") or r.get("Fuente"))
        lon, lat, _ = reproj_planar(r.get("coordenada_x") or r.get("Coordenada X"), r.get("coordenada_y") or r.get("Coordenada Y"))

        q_dom = to_float(r.get("dom_stico") or r.get("domestico") or r.get("Doméstico"))
        q_pec = to_float(r.get("pecuario") or r.get("Pecuario"))
        q_agr = to_float(r.get("agr_cola") or r.get("agricola") or r.get("Agrícola"))
        q_ind = to_float(r.get("industrial") or r.get("Industrial"))
        q_ene = to_float(r.get("generaci_n_de_energ_a") or r.get("generacion_de_energia") or r.get("Generación de energía"))
        q_acu = to_float(r.get("acuicultura") or r.get("Acuicultura")) + to_float(r.get("pisc_cola") or r.get("piscicola") or r.get("Piscícola"))
        q_min = to_float(r.get("miner_a") or r.get("mineria") or r.get("Minería"))
        q_otr = (
            to_float(r.get("recreaci_n") or r.get("recreacion") or r.get("Recreación")) +
            to_float(r.get("ariete") or r.get("Ariete")) +
            to_float(r.get("agroindustrial") or r.get("Agroindustrial"))
        )
        q_tot = to_float(r.get("total_caudal") or r.get("Total caudal"))
        if q_tot <= 0:
            q_tot = q_dom + q_pec + q_agr + q_ind + q_ene + q_acu + q_min + q_otr

        usos_map = [
            ("Generacion de energia", q_ene), ("Domestico", q_dom), ("Acuicultura", q_acu),
            ("Agricola", q_agr), ("Industrial", q_ind), ("Mineria", q_min),
            ("Pecuario", q_pec), ("Otros", q_otr)
        ]
        usos_map.sort(key=lambda x: x[1], reverse=True)
        uso_p = usos_map[0][0] if usos_map[0][1] > 0 else "No especificado"

        asunto = norm_text(r.get("asunto") or r.get("Asunto"))
        tipo_rec = "Subterranea" if "SUBTERR" in asunto.upper() else "Superficial"

        key = make_id("CORANTIOQUIA", exp, fuente, round(lon, 4) if lon else 0, round(lat, 4) if lat else 0)
        if key in out and out[key]["q_lps"] >= q_tot:
            continue

        nat = norm_text(r.get("naturaleza") or r.get("Naturaleza"))
        cls = norm_text(r.get("clase_de_empresa") or r.get("Clase de Empresa"))
        rec = {
            "id_registro": key,
            "autoridad": "CORANTIOQUIA",
            "origen_fuente": "CORANTIOQUIA_3gcd",
            "tipo_recurso": tipo_rec,
            "id_concesion": None,
            "id_captacion": None,
            "expediente": exp,
            "resolucion": norm_text(r.get("resoluci_n_que_decide") or r.get("resolucion_que_decide") or r.get("Resolución que decide")),
            "estado": norm_text(r.get("estado") or r.get("Estado"), "Activo"),
            "vigencia_ini": parse_date_iso(r.get("vigencia_inicial") or r.get("Vigencia inicial")),
            "vigencia_fin": parse_date_iso(r.get("vigencia_final") or r.get("Vigencia final")),
            "es_vigente": True,
            "usuario": f"{nat} ({cls})".strip(" ()") if (nat or cls) else "Titular Corantioquia",
            "naturaleza": nat or None,
            "clase_empresa": cls or None,
            "municipio": norm_text(r.get("municipio") or r.get("Municipio")),
            "divipola_mun": None,
            "fuente": fuente,
            "cuenca_origen": norm_text(r.get("cuenca") or r.get("Cuenca")),
            "uso_principal": uso_p,
            "q_lps": round(q_tot, 4),
            "q_dom_lps": round(q_dom, 4),
            "q_pec_lps": round(q_pec, 4),
            "q_agr_lps": round(q_agr, 4),
            "q_ind_lps": round(q_ind, 4),
            "q_ene_lps": round(q_ene, 4),
            "q_acu_lps": round(q_acu, 4),
            "q_min_lps": round(q_min, 4),
            "q_otr_lps": round(q_otr, 4),
            "altitud_m": to_float(r.get("cota") or r.get("Cota"), None),
            "lon": lon if in_antioquia(lon, lat) else None,
            "lat": lat if in_antioquia(lon, lat) else None,
            "fecha_corte_fuente": parse_date_iso(r.get("fecha_caudales") or r.get("Fecha caudales")) or TODAY.isoformat(),
            "lote_sync": lote,
        }
        qa_c, qa_m, f_c = classify_concesion(rec)
        rec["qa_clase"] = qa_c
        rec["qa_motivo"] = qa_m
        rec["f_cons"] = f_c
        out[key] = rec
    return list(out.values())


def process_sirh_4q6d(raw_rows, corant_exps, lote):
    dedup = {}
    for r in raw_rows:
        aut = norm_text(r.get("autoridad")).upper()
        exp = norm_text(r.get("num_expediente"))
        if aut == "CORANTIOQUIA" and exp and exp.upper() in corant_exps:
            continue
        id_c = norm_text(r.get("idconcesion"))
        id_p = norm_text(r.get("idcaptacion"))
        k = (aut, id_c, id_p)
        q_u = to_float(r.get("caudal_x_usos"), -1.0)
        if k not in dedup or q_u > to_float(dedup[k].get("caudal_x_usos"), -1.0):
            dedup[k] = r

    seen_conc_fallback = set()
    out = {}
    for (aut, id_c, id_p), r in dedup.items():
        q_usos = to_float(r.get("caudal_x_usos"), -1.0)
        q_conc = to_float(r.get("caudal_concesionado"), 0.0)
        if q_usos > 0:
            q_lps = q_usos
        else:
            conc_key = (aut, id_c or norm_text(r.get("num_expediente")))
            if conc_key in seen_conc_fallback:
                q_lps = 0.0
            else:
                seen_conc_fallback.add(conc_key)
                q_lps = max(0.0, q_conc)

        lat = dms_to_dd(r.get("grados_lat"), r.get("minutos_lat"), r.get("segundos_lat"), is_lon=False)
        lon = dms_to_dd(r.get("grados_long"), r.get("minutos_long"), r.get("segundos_long"), is_lon=True)
        exp = norm_text(r.get("num_expediente"))
        fuente = norm_text(r.get("nombrefuente"))

        key = make_id(aut, id_c, id_p, exp)
        rec = {
            "id_registro": key,
            "autoridad": aut,
            "origen_fuente": "SIRH_4q6d",
            "tipo_recurso": "Superficial",
            "id_concesion": id_c or None,
            "id_captacion": id_p or None,
            "expediente": exp,
            "resolucion": norm_text(r.get("num_res_caudal")),
            "estado": norm_text(r.get("estado_captacion"), "Activo"),
            "vigencia_ini": None,
            "vigencia_fin": None,
            "es_vigente": True,
            "usuario": f"Titular SIRH ({aut})",
            "naturaleza": None,
            "clase_empresa": None,
            "municipio": norm_text(r.get("nommunicipio_cap") or r.get("nommunicipiopredio")),
            "divipola_mun": norm_text(r.get("divipolamun_cap") or r.get("divipolamun")),
            "fuente": fuente,
            "cuenca_origen": norm_text(r.get("subzona") or r.get("codigofuente")),
            "uso_principal": "No especificado (SIRH)",
            "q_lps": round(q_lps, 4),
            "q_dom_lps": 0.0, "q_pec_lps": 0.0, "q_agr_lps": 0.0, "q_ind_lps": 0.0,
            "q_ene_lps": 0.0, "q_acu_lps": 0.0, "q_min_lps": 0.0, "q_otr_lps": 0.0,
            "altitud_m": to_float(r.get("altitud"), None),
            "lon": lon if in_antioquia(lon, lat) else None,
            "lat": lat if in_antioquia(lon, lat) else None,
            "fecha_corte_fuente": parse_date_iso(r.get("fechaproceso")) or TODAY.isoformat(),
            "lote_sync": lote,
        }
        qa_c, qa_m, f_c = classify_concesion(rec)
        rec["qa_clase"] = qa_c
        rec["qa_motivo"] = qa_m
        rec["f_cons"] = f_c
        out[key] = rec
    return list(out.values())


def process_sirh_vertimientos(pts_rows, perm_rows, lote):
    perm_by_id = {}
    for p in perm_rows:
        pid = norm_text(p.get("idpermisov"))
        if pid:
            perm_by_id[pid] = p

    out = {}
    for r in pts_rows:
        aut = norm_text(r.get("autoridad")).upper()
        pid = norm_text(r.get("idpermisov"))
        vid = norm_text(r.get("idvertimiento"))
        p = perm_by_id.get(pid, {})

        lat = dms_to_dd(r.get("grados_lat"), r.get("minutos_lat"), r.get("segundos_lat"), is_lon=False)
        lon = dms_to_dd(r.get("grados_long"), r.get("minutos_long"), r.get("segundos_long"), is_lon=True)

        v_ini = parse_date_iso(p.get("vigencias_desde"))
        v_fin = parse_date_iso(p.get("vigencia_hasta"))
        es_vig = True
        if v_fin:
            try:
                es_vig = datetime.strptime(v_fin, "%Y-%m-%d").date() >= TODAY
            except Exception:
                es_vig = True

        q_v = to_float(r.get("caudaldiseno"), 0.0)
        if q_v <= 0:
            q_v = to_float(p.get("caudal"), 0.0)

        qa_c = "valido"
        qa_m = "Vertimiento georreferenciado SIRH"
        if not in_antioquia(lon, lat):
            qa_c, qa_m = "cuarentena", "Coordenada ausente o fuera de Antioquia"
        elif not es_vig:
            qa_c, qa_m = "vencido", f"Permiso vencido ({v_fin})"

        key = make_id(aut, pid, vid, r.get("num_expediente"))
        out[key] = {
            "id_registro": key,
            "autoridad": aut,
            "origen_fuente": "SIRH_7peu_yvc3",
            "id_permiso": pid or None,
            "id_vertimiento": vid or None,
            "expediente": norm_text(r.get("num_expediente") or p.get("num_expediente")),
            "resolucion": norm_text(r.get("num_res_permiso_vert") or p.get("num_res_permiso_vert")),
            "estado": "Vigente" if es_vig else "Vencido",
            "vigencia_ini": v_ini,
            "vigencia_fin": v_fin,
            "es_vigente": es_vig,
            "municipio": norm_text(r.get("nommunicipio_ver") or r.get("nommunicipiopredio")),
            "divipola_mun": norm_text(r.get("divipolamun_ver") or r.get("divipolamun")),
            "fuente_receptora": norm_text(r.get("fuente")),
            "tipo_vertimiento": norm_text(r.get("tipovertimiento"), "No especificado"),
            "tipo_flujo": norm_text(r.get("tipoflujo")),
            "tratamiento": norm_text(p.get("resolucion_psmv")),
            "tiempo_desc_h": to_float(r.get("tiempo_descarga"), None),
            "frecuencia_d_mes": to_float(r.get("frecuencia"), None),
            "q_vert_lps": round(q_v, 4),
            "qa_clase": qa_c,
            "qa_motivo": qa_m,
            "altitud_m": to_float(r.get("altitud"), None),
            "lon": lon if in_antioquia(lon, lat) else None,
            "lat": lat if in_antioquia(lon, lat) else None,
            "fecha_corte_fuente": parse_date_iso(r.get("fechaproceso")) or TODAY.isoformat(),
            "lote_sync": lote,
        }
    return list(out.values())


def supabase_upsert(supa_url, svc_key, table, rows, chunk_size=500):
    endpoint = f"{supa_url.rstrip('/')}/rest/v1/{table}?on_conflict=id_registro"
    headers = {
        "apikey": svc_key,
        "Authorization": f"Bearer {svc_key}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    total = len(rows)
    for i in range(0, total, chunk_size):
        chunk = rows[i:i + chunk_size]
        data = json.dumps(chunk, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(endpoint, data=data, headers=headers, method="POST")
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    _ = r.read()
                break
            except urllib.error.HTTPError as he:
                err_body = he.read().decode("utf-8", errors="replace")[:400]
                if attempt == 2:
                    raise RuntimeError(f"HTTP {he.code} en {table} lote {i}: {err_body}")
                time.sleep(2 * (attempt + 1))
        if (i // chunk_size) % 10 == 0 or i + chunk_size >= total:
            print(f"    -> {table}: {min(i + chunk_size, total):,}/{total:,} filas sincronizadas")


def supabase_post_json(supa_url, svc_key, path, payload):
    endpoint = f"{supa_url.rstrip('/')}{path}"
    headers = {
        "apikey": svc_key,
        "Authorization": f"Bearer {svc_key}",
        "Content-Type": "application/json",
    }
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(endpoint, data=data, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=150) as r:
        return r.read().decode("utf-8", errors="replace")


def summarize(rows, q_field):
    by_aut = {}
    by_qa = {}
    for r in rows:
        a = r["autoridad"]
        q = to_float(r.get(q_field), 0.0)
        by_aut.setdefault(a, {"n": 0, "q_m3s": 0.0})
        by_aut[a]["n"] += 1
        by_aut[a]["q_m3s"] = round(by_aut[a]["q_m3s"] + q / 1000.0, 3)
        c = r["qa_clase"]
        by_qa.setdefault(c, {"n": 0, "q_m3s": 0.0})
        by_qa[c]["n"] += 1
        by_qa[c]["q_m3s"] = round(by_qa[c]["q_m3s"] + q / 1000.0, 3)
    return {"total_registros": len(rows), "por_autoridad": by_aut, "por_qa": by_qa}



# ==============================================================================
# CONECTORES ADICIONALES: AMVA (ArcGIS REST oficial) + CORPOURABA SUBTERRANEAS
# ==============================================================================
AMVA_MPIO_CENTROIDS = [
    ("MEDELLIN", -75.5812, 6.2442), ("BELLO", -75.5580, 6.3373),
    ("ITAGUI", -75.6114, 6.1719), ("ENVIGADO", -75.5862, 6.1699),
    ("SABANETA", -75.6166, 6.1515), ("LA ESTRELLA", -75.6431, 6.1576),
    ("CALDAS", -75.6357, 6.0911), ("COPACABANA", -75.5089, 6.3463),
    ("GIRARDOTA", -75.4483, 6.3776), ("BARBOSA", -75.3314, 6.4381),
]

URABA_MPIO_CENTROIDS = [
    ("TURBO", -76.7282, 8.0926), ("APARTADO", -76.6259, 7.8830),
    ("CAREPA", -76.6540, 7.7580), ("CHIGORODO", -76.6812, 7.6669),
    ("MUTATA", -76.4362, 7.2440), ("NECOCLI", -76.7836, 8.4261),
    ("SAN PEDRO DE URABA", -76.3767, 8.2752), ("ARBOLETES", -76.4269, 8.8506),
    ("SAN JUAN DE URABA", -76.5297, 8.7592), ("MURINDO", -76.7530, 6.9840),
    ("VIGIA DEL FUERTE", -76.8950, 6.5880),
]

def _fix_cp850(txt):
    if not txt:
        return ""
    s = str(txt)
    for bad, good in [("¢", "ó"), ("¡", "í"), ("§", "°"), ("£", "ú"), ("¤", "ñ"), ("¥", "Ñ"), ("‚", "é")]:
        s = s.replace(bad, good)
    return norm_text(s)

def _nearest_mpio(lon, lat, centroids, fallback):
    if lon is None or lat is None:
        return fallback
    best_m, best_d = fallback, 1e9
    for m, cx, cy in centroids:
        d = (lon - cx) ** 2 + (lat - cy) ** 2
        if d < best_d:
            best_d, best_m = d, m
    return best_m

def _map_uso_q(uso_txt, q_val):
    u = str(uso_txt or "").upper()
    qs = dict(q_dom=0.0, q_pec=0.0, q_agr=0.0, q_ind=0.0, q_ene=0.0, q_acu=0.0, q_min=0.0, q_otr=0.0)
    if any(k in u for k in ("HUMANO", "DOMEST", "ACUEDUCT", "POTABLE")):
        qs["q_dom"] = q_val
        uso_p = "Domestico"
    elif any(k in u for k in ("AGRIC", "RIEGO", "BANAN", "CULTIV")):
        qs["q_agr"] = q_val
        uso_p = "Agricola"
    elif any(k in u for k in ("PECUAR", "GANAD", "PORCIC", "AVIC")):
        qs["q_pec"] = q_val
        uso_p = "Pecuario"
    elif any(k in u for k in ("INDUST", "LAVAD", "COMERC", "SERVIC", "CONSTR")):
        qs["q_ind"] = q_val
        uso_p = "Industrial"
    elif any(k in u for k in ("ENERG", "HIDROEL")):
        qs["q_ene"] = q_val
        uso_p = "Generacion de energia"
    elif any(k in u for k in ("PISCIC", "ACUIC")):
        qs["q_acu"] = q_val
        uso_p = "Acuicultura"
    elif any(k in u for k in ("MINER",)):
        qs["q_min"] = q_val
        uso_p = "Mineria"
    else:
        qs["q_otr"] = q_val
        uso_p = norm_text(uso_txt, "No especificado") or "No especificado"
    return uso_p, qs

def arcgis_fetch_all(lyr_url, max_pages=6, timeout=30):
    ctx = ssl._create_unverified_context()
    feats = []
    offset = 0
    for _ in range(max_pages):
        params = urllib.parse.urlencode({
            "where": "1=1",
            "outFields": "*",
            "outSR": "4326",
            "resultOffset": offset,
            "resultRecordCount": 1000,
            "f": "pjson",
        })
        req = urllib.request.Request(
            f"{lyr_url}/query?{params}",
            headers={"User-Agent": "SIHCLI-POTER-ETL/2.0"}
        )
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
            data = json.loads(r.read().decode("utf-8", errors="replace"))
        batch = data.get("features", [])
        if not batch:
            break
        feats.extend(batch)
        if len(batch) < 1000:
            break
        offset += 1000
    return feats

def process_corpouraba_bi4c(raw_rows, lote):
    out = {}
    for r in raw_rows:
        lon = to_float(r.get("x"), None)
        lat = to_float(r.get("y"), None)
        if not in_antioquia(lon, lat):
            lon, lat = None, None
        exp = norm_text(r.get("expediente"))
        id_cap = norm_text(r.get("id_captaci") or r.get("fid"))
        nombre_cap = norm_text(r.get("nombre_cap"), "Pozo Uraba")
        prof = to_float(r.get("profundida"), None)
        fuente_txt = f"{nombre_cap} (Prof {prof:.0f}m)" if prof and prof > 0 else nombre_cap
        q_tot = to_float(r.get("caudal_oto"), 0.0)
        uso_raw = norm_text(r.get("uso"), "Agricola")
        uso_p, qs = _map_uso_q(uso_raw, q_tot)

        v_ini = parse_date_iso(r.get("fecha_acto") or r.get("fecha_soli"))
        v_fin = parse_date_iso(r.get("fecha_fina"))
        vigente = (not v_fin) or (v_fin >= TODAY.isoformat())
        estado = "Vigente" if vigente else "Vencida"

        mpio = None
        nc_up = nombre_cap.upper()
        for m_name, _, _ in URABA_MPIO_CENTROIDS:
            if m_name in nc_up:
                mpio = m_name
                break
        if not mpio:
            mpio = _nearest_mpio(lon, lat, URABA_MPIO_CENTROIDS, "URABA")

        key = make_id("CORPOURABA_SUBT", exp, id_cap, round(lon, 4) if lon else 0, round(lat, 4) if lat else 0)
        if key in out and out[key]["q_lps"] >= q_tot:
            continue

        rec = {
            "id_registro": key,
            "autoridad": "CORPOURABA",
            "origen_fuente": "CORPOURABA_bi4c",
            "tipo_recurso": "Subterranea",
            "id_concesion": None,
            "id_captacion": id_cap or None,
            "expediente": exp or None,
            "resolucion": None,
            "estado": estado,
            "vigencia_ini": v_ini,
            "vigencia_fin": v_fin,
            "es_vigente": vigente,
            "usuario": nombre_cap,
            "naturaleza": None,
            "clase_empresa": None,
            "municipio": mpio,
            "divipola_mun": None,
            "fuente": fuente_txt,
            "cuenca_origen": "URABA",
            "uso_principal": uso_p,
            "q_lps": round(q_tot, 4),
            "q_dom_lps": round(qs["q_dom"], 4),
            "q_pec_lps": round(qs["q_pec"], 4),
            "q_agr_lps": round(qs["q_agr"], 4),
            "q_ind_lps": round(qs["q_ind"], 4),
            "q_ene_lps": round(qs["q_ene"], 4),
            "q_acu_lps": round(qs["q_acu"], 4),
            "q_min_lps": round(qs["q_min"], 4),
            "q_otr_lps": round(qs["q_otr"], 4),
            "altitud_m": None,
            "lon": lon,
            "lat": lat,
            "fecha_corte_fuente": TODAY.isoformat(),
            "lote_sync": lote,
        }
        qa_c, qa_m, f_c = classify_concesion(rec)
        rec["qa_clase"] = qa_c
        rec["qa_motivo"] = qa_m
        rec["f_cons"] = f_c
        out[key] = rec
    return list(out.values())

def process_amva_arcgis(sirh_amva_coords, lote):
    out = {}
    pozos_coords = []

    try:
        feats_p = arcgis_fetch_all("https://sim.metropol.gov.co/arcgis/rest/services/Aguas/Aguas_Aguas/MapServer/11", max_pages=3)
    except Exception as e:
        print(f"    [WARN] No se pudo consultar AMVA Aguas_Aguas/11: {e}")
        feats_p = []

    for ft in feats_p:
        a = ft.get("attributes") or {}
        g = ft.get("geometry") or {}
        lon, lat = to_float(g.get("x"), None), to_float(g.get("y"), None)
        if not in_antioquia(lon, lat):
            continue
        pozos_coords.append((lon, lat))
        oid = str(a.get("OBJECTID") or "")
        mpio = _fix_cp850(a.get("MUNICIPIO") or "") or _nearest_mpio(lon, lat, AMVA_MPIO_CENTROIDS, "MEDELLIN")
        emp = _fix_cp850(a.get("EMPRESA") or "") or "Usuario Subterraneo AMVA"
        exp = _fix_cp850(a.get("NO_EXPEDIE") or "")
        if exp.lower() in ("no tiene", "sin expediente", "-", "none", "null"):
            exp = ""
        tipo = _fix_cp850(a.get("TIPO") or "Pozo")
        func = _fix_cp850(a.get("FUNCION") or "Activo")
        vigente = func.lower() in ("activo", "")
        form = _fix_cp850(a.get("FORMACION") or "")
        simb = _fix_cp850(a.get("SIMBOLO") or "")
        prof = to_float(a.get("PROF"), None)
        niv = to_float(a.get("NIVEL"), None)
        alt = to_float(a.get("ALTURA"), None)
        q_raw = str(a.get("QEXP") or "").strip().replace(",", ".")
        m_num = re.search(r"(\d+(?:\.\d+)?)", q_raw)
        q_tot = float(m_num.group(1)) if m_num else 0.0
        if q_tot > 500:
            q_tot = 0.0
        uso_raw = _fix_cp850(a.get("USOS") or a.get("CLASE") or "Industrial")
        uso_p, qs = _map_uso_q(uso_raw, q_tot)

        meta_parts = [tipo]
        if prof and prof > 0: meta_parts.append(f"Prof {prof:.0f}m")
        if niv and niv > 0: meta_parts.append(f"NF {niv:.1f}m")
        if simb or form: meta_parts.append(simb or form)
        fuente_txt = " · ".join(meta_parts)
        tipo_rec = "Superficial" if "DRENAJE" in tipo.upper() else "Subterranea"

        key = make_id("AMVA_POZO", oid, exp, round(lon, 5), round(lat, 5))
        rec = {
            "id_registro": key,
            "autoridad": "AMVA",
            "origen_fuente": "AMVA_Aguas11",
            "tipo_recurso": tipo_rec,
            "id_concesion": None,
            "id_captacion": f"AMVA-P-{oid}" if oid else None,
            "expediente": exp or None,
            "resolucion": None,
            "estado": func or "Activo",
            "vigencia_ini": None,
            "vigencia_fin": None,
            "es_vigente": vigente,
            "usuario": emp,
            "naturaleza": None,
            "clase_empresa": _fix_cp850(a.get("CLASE") or "") or None,
            "municipio": mpio.upper(),
            "divipola_mun": None,
            "fuente": fuente_txt,
            "cuenca_origen": "RIO ABURRA",
            "uso_principal": uso_p,
            "q_lps": round(q_tot, 4),
            "q_dom_lps": round(qs["q_dom"], 4),
            "q_pec_lps": round(qs["q_pec"], 4),
            "q_agr_lps": round(qs["q_agr"], 4),
            "q_ind_lps": round(qs["q_ind"], 4),
            "q_ene_lps": round(qs["q_ene"], 4),
            "q_acu_lps": round(qs["q_acu"], 4),
            "q_min_lps": round(qs["q_min"], 4),
            "q_otr_lps": round(qs["q_otr"], 4),
            "altitud_m": alt if (alt and alt > 0) else None,
            "lon": lon,
            "lat": lat,
            "fecha_corte_fuente": TODAY.isoformat(),
            "lote_sync": lote,
        }
        qa_c, qa_m, f_c = classify_concesion(rec)
        rec["qa_clase"] = qa_c
        rec["qa_motivo"] = qa_m
        rec["f_cons"] = f_c
        out[key] = rec

    def _is_hq_dummy(lo, la):
        return abs(lo - (-75.58119)) < 0.00025 and abs(la - 6.24415) < 0.00025

    def _near_any(lo, la, ref_pts, tol=0.00025):
        for rx, ry in ref_pts:
            if abs(lo - rx) < tol and abs(la - ry) < tol:
                return True
        return False

    for tipo_rec, orig_tag, url_lyr, ref_dedup in [
        ("Subterranea", "AMVA_Subt_N", "https://sim.metropol.gov.co/arcgis/rest/services/Tramites_Ambientales/VWG_CAPTACION_SUBTERRANEA_N/MapServer/0", pozos_coords),
        ("Superficial", "AMVA_Sup_N",  "https://sim.metropol.gov.co/arcgis/rest/services/Tramites_Ambientales/CAPTACION_SUPERFICIAL_N/MapServer/0", sirh_amva_coords),
    ]:
        try:
            feats_t = arcgis_fetch_all(url_lyr, max_pages=3)
        except Exception as e:
            print(f"    [WARN] No se pudo consultar {orig_tag}: {e}")
            feats_t = []
        for ft in feats_t:
            a = ft.get("attributes") or {}
            g = ft.get("geometry") or {}
            lon, lat = to_float(g.get("x"), None), to_float(g.get("y"), None)
            if not in_antioquia(lon, lat) or _is_hq_dummy(lon, lat):
                continue
            if _near_any(lon, lat, ref_dedup):
                continue
            id_c = str(a.get("ID_CAPTACION") or a.get("OBJECTID") or "")
            desc = _fix_cp850(a.get("DESCRIPCION") or "")
            n_fnt = _fix_cp850(a.get("NOMBRE_FUENTE") or "")
            fuente_txt = n_fnt or desc or (f"Captacion {tipo_rec} SIM-AMVA")
            mpio = _nearest_mpio(lon, lat, AMVA_MPIO_CENTROIDS, "MEDELLIN")
            dt_ms = a.get("D_ACTUALIZ")
            f_corte = TODAY.isoformat()
            if isinstance(dt_ms, (int, float)) and dt_ms > 0:
                try:
                    f_corte = datetime.fromtimestamp(dt_ms / 1000.0, tz=timezone.utc).date().isoformat()
                except Exception:
                    pass
            key = make_id(orig_tag, id_c, round(lon, 5), round(lat, 5))
            if key in out:
                continue
            rec = {
                "id_registro": key,
                "autoridad": "AMVA",
                "origen_fuente": orig_tag,
                "tipo_recurso": tipo_rec,
                "id_concesion": None,
                "id_captacion": f"{orig_tag}-{id_c}" if id_c else None,
                "expediente": f"SIM-AMVA-{id_c}" if id_c else None,
                "resolucion": None,
                "estado": "Registrado SIM-AMVA",
                "vigencia_ini": None,
                "vigencia_fin": None,
                "es_vigente": True,
                "usuario": desc[:120] if desc else "Titular SIM-AMVA",
                "naturaleza": None,
                "clase_empresa": None,
                "municipio": mpio,
                "divipola_mun": None,
                "fuente": fuente_txt[:160],
                "cuenca_origen": "RIO ABURRA",
                "uso_principal": "No especificado",
                "q_lps": 0.0,
                "q_dom_lps": 0.0, "q_pec_lps": 0.0, "q_agr_lps": 0.0, "q_ind_lps": 0.0,
                "q_ene_lps": 0.0, "q_acu_lps": 0.0, "q_min_lps": 0.0, "q_otr_lps": 0.0,
                "altitud_m": None,
                "lon": lon,
                "lat": lat,
                "fecha_corte_fuente": f_corte,
                "lote_sync": lote,
            }
            qa_c, qa_m, f_c = classify_concesion(rec)
            rec["qa_clase"] = qa_c
            rec["qa_motivo"] = qa_m or "Captacion georreferenciada SIM-AMVA (sin caudal publicado)"
            rec["f_cons"] = f_c
            out[key] = rec

    return list(out.values())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="Ejecuta descarga y depuracion sin escribir en Supabase")
    args = ap.parse_args()

    lote = f"RURH_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M')}"
    print(f"=== ETL RURH / SIRH ANTIOQUIA ({lote}) ===")

    print("1/4 Descargando Corantioquia Concesiones (3gcd-b5i3)...")
    cor_raw = socrata_fetch_all("3gcd-b5i3")
    conc_cor = process_corantioquia_3gcd(cor_raw, lote)
    cor_exps = {r["expediente"].upper() for r in conc_cor if r["expediente"]}
    print(f"    -> {len(cor_raw):,} crudas -> {len(conc_cor):,} deduplicadas")

    print("2/4 Descargando SIRH Nacional Captaciones Antioquia (4q6d-6s7b)...")
    sirh_raw = socrata_fetch_all("4q6d-6s7b", "divipoladpto='05'")
    conc_sirh = process_sirh_4q6d(sirh_raw, cor_exps, lote)
    print(f"    -> {len(sirh_raw):,} crudas -> {len(conc_sirh):,} depuradas (sin traslape Corantioquia)")

    print("2b/4 Descargando Corpouraba Aguas Subterraneas (bi4c-myu3)...")
    try:
        corp_sub_raw = socrata_fetch_all("bi4c-myu3")
        conc_corp_sub = process_corpouraba_bi4c(corp_sub_raw, lote)
        print(f"    -> {len(corp_sub_raw):,} crudas -> {len(conc_corp_sub):,} subterraneas Corpouraba")
    except Exception as e:
        print(f"    [WARN] Fallo descarga bi4c-myu3: {e}")
        conc_corp_sub = []

    print("2c/4 Descargando AMVA ArcGIS oficial (Pozos Aguas_Aguas/11 + Tramites Subterranea/Superficial)...")
    sirh_amva_coords = [(r["lon"], r["lat"]) for r in conc_sirh if r["autoridad"] == "AMVA" and r.get("lon") and r.get("lat")]
    conc_amva = process_amva_arcgis(sirh_amva_coords, lote)
    print(f"    -> {len(conc_amva):,} captaciones AMVA oficiales depuradas (pozos + tramites sin pin sede)")

    all_conc = conc_cor + conc_sirh + conc_corp_sub + conc_amva

    print("3/4 Descargando SIRH Vertimientos Antioquia (7peu-q4hn + yvc3-bs94)...")
    v_pts = socrata_fetch_all("7peu-q4hn", "divipoladpto='05'")
    v_perm = socrata_fetch_all("yvc3-bs94", "divipoladpto='05'")
    all_vert = process_sirh_vertimientos(v_pts, v_perm, lote)
    print(f"    -> {len(v_pts):,} puntos + {len(v_perm):,} permisos -> {len(all_vert):,} vertimientos depurados")

    res_conc = summarize(all_conc, "q_lps")
    res_vert = summarize(all_vert, "q_vert_lps")
    print("\n=== RESUMEN DEPURADO CONCESIONES ===")
    print(json.dumps(res_conc, indent=2, ensure_ascii=False))
    print("\n=== RESUMEN DEPURADO VERTIMIENTOS ===")
    print(json.dumps(res_vert, indent=2, ensure_ascii=False))

    if args.dry_run:
        print("\n[DRY-RUN] Simulacion terminada sin escribir en Supabase.")
        return

    supa_url = os.environ.get("SUPABASE_URL", "").strip()
    svc_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not supa_url or not svc_key:
        print("\n[ERROR] Define SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY antes de subir.", file=sys.stderr)
        sys.exit(2)

    print("\n4/4 Subiendo lotes depurados a Supabase...")
    supabase_upsert(supa_url, svc_key, "rurh_concesiones_maestra", all_conc)
    supabase_upsert(supa_url, svc_key, "rurh_vertimientos_maestra", all_vert)

    print("    -> Registrando bitacora en rurh_sync_log...")
    supabase_post_json(supa_url, svc_key, "/rest/v1/rurh_sync_log", {
        "lote_sync": lote,
        "fuentes": ["3gcd-b5i3", "4q6d-6s7b", "bi4c-myu3", "AMVA_ArcGIS", "7peu-q4hn", "yvc3-bs94"],
        "resumen_conc": res_conc,
        "resumen_vert": res_vert,
        "estado": "OK",
        "detalle": "Sincronizacion semestral automatica Antioquia (4 autoridades territoriales + ANLA)",
    })
    print("    -> Ejecutando cruce espacial PostGIS (sync_rurh_cuencas_y_presiones)...")
    rpc_res = supabase_post_json(supa_url, svc_key, "/rest/v1/rpc/sync_rurh_cuencas_y_presiones", {})
    print(f"    -> PostGIS OK: {rpc_res}")
    print("\n=== SINCRONIZACION RURH ANTIOQUIA COMPLETADA CON EXITO ===")


if __name__ == "__main__":
    main()