import cv2
import numpy as np

ALIASES = {
    "horse": ["pony", "colt", "mare", "stallion", "steed", "equine", "foal", "animal"],
    "cow": ["cattle", "bull", "calf", "bovine", "ox", "animal"],
    "sheep": ["lamb", "ram", "ewe", "animal"],
    "dog": ["puppy", "hound", "canine", "animal"],
    "cat": ["kitten", "feline", "kitty", "animal"],
    "bird": ["avian", "eagle", "hawk", "crow", "sparrow", "pigeon"],
    "person": ["player", "man", "woman", "guy", "human", "footballer", "athlete", "boy", "girl", "soccer player", "sportsman", "referee", "keeper", "actor"],
    "car": ["vehicle", "automobile", "auto", "sedan", "suv", "cab", "taxi"],
    "sports ball": ["ball", "soccer ball", "football", "basketball", "tennis ball"],
    "cell phone": ["phone", "mobile", "smartphone", "iphone", "telephone"],
    "potted plant": ["plant", "houseplant"],
    "dining table": ["table", "desk"],
    "couch": ["sofa", "lounge"],
    "motorcycle": ["bike", "motorbike"],
    "bicycle": ["cycle", "bike"],
    "airplane": ["plane", "aeroplane", "jet", "aircraft"],
}


COLORS = set("yellow gold blue cyan red green white black silver dark purple violet orange".split())


def parse(text):
    query = " ".join((text or "").lower().split())
    prefix, _, rest = query.partition(" ")
    if prefix in COLORS and rest:
        return rest.removesuffix("s") if rest in ("cars","trucks","vehicles") else rest, prefix
    return query.removesuffix("s") if query in ("cars","trucks","vehicles") else query, None


def matches(name, query):
    name = name.lower()
    return query in ("", "all", "everything", "any", name) or query in ALIASES.get(name, ())


def score_color_crop(crop_bgr, color_name, label=""):
    if crop_bgr is None or crop_bgr.size == 0:
        return 0.0
    hsv = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2HSV)
    cn = color_name.lower()
    if "yellow" in cn or "gold" in cn:
        mask = cv2.inRange(hsv, (17, 65, 65), (37, 255, 255))
    elif cn == "cyan":
        mask = cv2.inRange(hsv, (85, 55, 55), (94, 255, 255))
    elif cn == "blue":
        mask = cv2.inRange(hsv, (95, 55, 55), (135, 255, 255))
    elif "red" in cn:
        m1 = cv2.inRange(hsv, (0, 65, 65), (10, 255, 255))
        m2 = cv2.inRange(hsv, (170, 65, 65), (180, 255, 255))
        mask = cv2.bitwise_or(m1, m2)
    elif "green" in cn:
        mask = cv2.inRange(hsv, (40, 55, 55), (85, 255, 255))
    elif "white" in cn or "silver" in cn or "light" in cn:
        mask = cv2.inRange(hsv, (0, 0, 180), (180, 40, 255))
    elif "black" in cn or "dark" in cn:
        mask = cv2.inRange(hsv, (0, 0, 0), (180, 255, 50))
    elif "purple" in cn or "violet" in cn:
        mask = cv2.inRange(hsv, (125, 50, 50), (160, 255, 255))
    elif "orange" in cn:
        mask = cv2.inRange(hsv, (10, 70, 70), (20, 255, 255))
    else:
        return 0.0
    if label.lower() in {"car", "bus", "truck"} and cn in COLORS:
        # Glass reflects the sky. Require evidence on the body, away from
        # adjacent vehicles, the road, license plates and the windshield.
        h, w = mask.shape
        if min(h, w) < 10:
            return 0.0
        if cn in {"blue", "cyan", "green", "red", "yellow", "gold",
                  "orange", "purple", "violet"}:
            mask[hsv[:, :, 1] < 90] = 0
        if cn == "blue":
            # Reject low-saturation blue-gray glass and cyan reflections.
            mask = cv2.inRange(hsv, (101, 135, 48), (132, 255, 255))
            # A badge, plate or occlusion near the center should not veto
            # consistent paint across both sides of the lower body.
            paint = cv2.inRange(hsv, (100, 125, 40), (132, 255, 255))
            band = paint[int(.49*h):int(.81*h)]
            sides = [band[:,int(l*w):int(r*w)] for l,r in ((.12,.40),(.60,.88))]
            evidence = [np.mean(side > 0) for side in sides]
            if min(evidence) >= .24 and np.mean(evidence) >= .31 and np.mean(paint > 0) >= .15:
                return float(np.mean(evidence))
            if np.count_nonzero(mask) < .20 * mask.size:
                return 0.0
        body = mask[int(.48*h):int(.83*h), int(.13*w):int(.87*w)]
        coverage = float(np.count_nonzero(body) / body.size)
        if coverage < .28:
            return 0.0
        # A small blue plate or a narrow stripe is not paint.
        if np.mean(np.mean(body > 0, axis=1) >= .25) < .4:
            return 0.0
        return coverage
    return float(np.sum(mask > 0) / mask.size)



def merge(boxes):
    """Class-aware NMS. Prefer complete boxes over tile-edge fragments."""
    kept = []
    def area(b):
        return (b["x_max"]-b["x_min"]) * (b["y_max"]-b["y_min"])

    for box in sorted(boxes, key=lambda b: (b.get("_cut", False), -b["confidence"])):
        cut = box.pop("_cut", False)
        if area(box) <= 0:
            continue
        for other in kept:
            if other["label"] != box["label"]:
                continue
            w = min(other["x_max"], box["x_max"]) - max(other["x_min"], box["x_min"])
            h = min(other["y_max"], box["y_max"]) - max(other["y_min"], box["y_min"])
            overlap = max(w, 0) * max(h, 0)
            if overlap >= .5 * (area(other) + area(box) - overlap):
                break
            if cut and overlap >= .8 * area(box):
                break
        else:
            kept.append(box)
    return kept
