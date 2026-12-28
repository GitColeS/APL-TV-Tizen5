"""The Video Store's models and materials, fetched from their makers (all CC0: see app/3d/CREDITS.txt).

    python tools/store3d/get.py <folder>

Poly Haven (https://polyhaven.com, CC0): models as glTF with 1K pictures. ambientCG (https://ambientcg.com, CC0): materials as
JPG. Only models and pictures are read, nothing found in them is run."""
import concurrent.futures as cf, io, json, os, sys, urllib.request, zipfile

DL = sys.argv[1] if len(sys.argv) > 1 else "E:/blender-apl/dl"
MODELS = ["television_02", "WetFloorSign_01", "security_camera_01", "wall_clock", "plastic_crate_02", "cardboard_box_01", "potted_plant_02", "potted_plant_04",
          "office_notepads", "stationery_supplies", "clipboard", "vintage_stapler", "rubber_duck_toy", "metal_stool_03", "fire_alarm",
          "street_lamp_01", "covered_car"]
MATERIALS = ["Carpet012_1K-JPG", "Tiles043_1K-JPG", "PaintedPlaster017_1K-JPG", "Asphalt025C_1K-JPG", "PavingStones130_1K-JPG"]
UA = {"User-Agent": "Mozilla/5.0"}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()


def model(i):
    d = os.path.join(DL, "polyhaven", i)
    if os.path.exists(os.path.join(d, "done")):
        return i + ": there"
    os.makedirs(d, exist_ok=True)
    f = json.loads(get("https://api.polyhaven.com/files/" + i))["gltf"]["1k"]["gltf"]
    open(os.path.join(d, i + ".gltf"), "wb").write(get(f["url"]))
    for rel, x in f["include"].items():
        if ".." in rel or os.path.isabs(rel):
            continue
        p = os.path.join(d, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, "wb").write(get(x["url"]))
    open(os.path.join(d, "done"), "w").close()
    return i + ": " + str(len(f["include"])) + " files"


def material(i):
    d = os.path.join(DL, "ambientcg", i)
    if os.path.exists(d):
        return i + ": there"
    z = zipfile.ZipFile(io.BytesIO(get("https://ambientcg.com/get?file=" + i + ".zip")))
    os.makedirs(d)
    for n in z.namelist():
        if n.lower().endswith((".jpg", ".png")) and "/" not in n:
            open(os.path.join(d, n), "wb").write(z.read(n))
    return i + ": " + str(len(z.namelist())) + " files"


if __name__ == "__main__":
    with cf.ThreadPoolExecutor(6) as ex:
        for f in [ex.submit(model, m) for m in MODELS] + [ex.submit(material, m) for m in MATERIALS]:
            try:
                print(f.result())
            except Exception as e:
                print("failed:", e)
