from functools import lru_cache
from threading import RLock

lock = RLock()
VISION = {"smolvlm": "HuggingFaceTB/SmolVLM-500M-Instruct",
          "qwen": "Qwen/Qwen3-VL-2B-Instruct",
          "florence": "florence-community/Florence-2-base"}

@lru_cache(maxsize=1)
def vision(name):
    from transformers import AutoProcessor, AutoModelForImageTextToText
    repo = VISION[name]
    return AutoProcessor.from_pretrained(repo), AutoModelForImageTextToText.from_pretrained(repo).eval()


def describe(name, image, prompt):
    with lock:
        processor, model = vision(name)
        if name == "florence":
            task = "<OCR>" if prompt else "<DETAILED_CAPTION>"
            inputs = processor(images=image, text=task, return_tensors="pt")
            output = model.generate(**inputs, max_new_tokens=256)
            return processor.post_process_generation(processor.decode(output[0]), task=task, image_size=image.size)[task]
        messages = [{"role":"user","content":[{"type":"image"},{"type":"text","text":prompt or "Describe this image."}]}]
        text = processor.apply_chat_template(messages, add_generation_prompt=True, tokenize=False)
        inputs = processor(images=image, text=text, return_tensors="pt")
        output = model.generate(**inputs, max_new_tokens=256)
        return processor.decode(output[0, inputs.input_ids.shape[1]:], skip_special_tokens=True)


@lru_cache(maxsize=2)
def load(name):
    from ultralytics import RTDETR, YOLOWorld, SAM
    if name == "world":
        return YOLOWorld("yolov8s-worldv2.pt")
    if name == "sam2":
        return SAM("sam2.1_t.pt")
    return RTDETR("rtdetr-l.pt")


def boxes(image, prompt, conf, name):
    with lock:
        detector = load(name)
        classes = [s.strip() for s in prompt.split(",") if s.strip()]
        if name == "world":
            if not classes:
                raise ValueError("Enter a text prompt")
            detector.set_classes(classes)
        result = detector(image, conf=conf, device="cpu")[0]
        return [dict(zip(("x_min","y_min","x_max","y_max"), b.xyxyn[0].tolist()),
                     label=result.names[int(b.cls.item())], confidence=b.conf.item())
                for b in result.boxes if name == "world" or not classes or
                result.names[int(b.cls.item())] in classes]


def mask(image, x, y):
    with lock:
        h, w = image.shape[:2]
        result = load("sam2")(image, points=[[x*(w-1), y*(h-1)]], labels=[1], device="cpu")[0]
        return result.masks.xy[0].tolist() if result.masks is not None and len(result.masks) else []
