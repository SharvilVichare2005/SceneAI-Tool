"""Optional local models. Never fetch from the network during an API request."""
from functools import lru_cache
from threading import RLock
import math
import numpy as np
from fastapi import HTTPException
from install_extra import ROOT

lock = RLock()


def capabilities():
    try:
        import torch
        cuda=torch.cuda.is_available()
    except ImportError:
        cuda=False
    return {"cuda":cuda,"qwen35":ready("qwen35"),"sam3":cuda and ready("sam3")}


def ready(name):
    return (ROOT/name/"config.json").is_file() and any((ROOT/name).glob("*.safetensors"))


@lru_cache(maxsize=3)
def load(name):
    if not ready(name):
        if name=="sam3":
            raise HTTPException(503,"SAM 3 needs approved facebook/sam3 weights and CUDA. Use the SAM 2 point tool for click masks.")
        raise HTTPException(503, f"Local {name} checkpoint unavailable")
    import transformers as t
    import torch
    device="cpu"
    if name in ("qwen35","sam3") and torch.cuda.is_available():
        # These two large encoders cannot coexist on a 6 GiB card.
        if ready("sam3") and ready("qwen35"):
            load.cache_clear()
        torch.cuda.empty_cache()
    if name=="qwen35" and torch.cuda.is_available():
        free,_=torch.cuda.mem_get_info()
        if free>=5_000_000_000:
            device="cuda"
    if name=="sam3":
        if not torch.cuda.is_available():
            raise HTTPException(503,"SAM 3 requires a CUDA-enabled installation")
        device="cuda"
    processor,model={
        "rf": ("AutoImageProcessor","RfDetrForObjectDetection"),
        "det": ("AutoImageProcessor","PPOCRV5MobileDetForObjectDetection"),
        "rec": ("AutoImageProcessor","PPOCRV5MobileRecForTextRecognition"),
        "qwen35": ("AutoProcessor","Qwen3_5ForConditionalGeneration"),
        "sam3": ("Sam3Processor","Sam3Model"),
    }[name]
    path=str(ROOT/name)
    proc=getattr(t,processor).from_pretrained(path,local_files_only=True)
    net=getattr(t,model).from_pretrained(path,local_files_only=True,dtype="auto",use_safetensors=True)
    try:
        return proc,net.eval().to(device)
    except torch.cuda.OutOfMemoryError as exc:
        if name!="qwen35":
            raise HTTPException(503,"Insufficient GPU memory for segmentation.") from exc
        net.cpu()
        torch.cuda.empty_cache()
        return proc,net


def detect(image, query, conf, name):
    import torch
    from matching import parse, matches, score_color_crop
    w,h=image.size
    query=query.strip().lower()
    if name=="sam3" and not query:
        raise HTTPException(422,"Enter a phrase for SAM 3")
    with lock, torch.inference_mode():
        proc,net=load(name)
        if name=="rf":
            batch=proc(images=image,return_tensors="pt")
            result=proc.post_process_object_detection(net(**batch),threshold=conf,target_sizes=[(h,w)])[0]
        else:
            batch=proc(images=image,text=query,return_tensors="pt").to("cuda")
            result=proc.post_process_instance_segmentation(net(**batch),threshold=conf,target_sizes=[(h,w)])[0]
        rows=[]
        for i,(box,score) in enumerate(zip(result["boxes"],result["scores"])):
            x,y,r,b=box.clamp(min=0).tolist()
            x,r=min(x,w),min(r,w)
            y,b=min(y,h),min(b,h)
            if r<=x or b<=y:
                continue
            label=query
            if name=="rf":
                label=net.config.id2label[int(result["labels"][i])]
                target,color=parse(query)
                if not matches(label,target):
                    continue
                if color and score_color_crop(np.array(image.crop((x,y,r,b)))[:,:,::-1],color,label)<.12:
                    continue
            row=dict(label=label,x_min=x/w,y_min=y/h,x_max=r/w,y_max=b/h,
                     confidence=float(score),sources=[name],status="uncertain")
            if name=="sam3":
                import cv2
                mask=result["masks"][i].cpu().numpy().astype(np.uint8)
                contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
                if contours:
                    points=max(contours,key=cv2.contourArea).reshape(-1,2)
                    if len(points)>=3:
                        row["polygon"]=(points/[w,h]).flatten().tolist()
            rows.append(row)
        return rows


def read_text(image):
    import torch
    import cv2
    from PIL import Image
    with lock, torch.inference_mode():
        proc,net=load("det")
        rec,reader=load("rec")
        batch=proc(images=image,return_tensors="pt")
        output=net(pixel_values=batch["pixel_values"])
        boxes=proc.post_process_object_detection(output,target_sizes=torch.tensor([image.size[::-1]]))[0]["boxes"]
        lines=[]
        pixels=np.asarray(image)
        for box in boxes[:64]:
            pts=np.asarray(box.tolist(),np.float32).reshape(4,2)
            w,h=[int(np.linalg.norm(pts[i]-pts[i+1])) for i in (0,1)]
            if min(w,h)<2:
                continue
            m=cv2.getPerspectiveTransform(pts,np.float32([[0,0],[w-1,0],[w-1,h-1],[0,h-1]]))
            crop=Image.fromarray(cv2.warpPerspective(pixels,m,(w,h)))
            if h>w*1.5:
                crop=crop.transpose(Image.Transpose.ROTATE_90)
            inputs=rec(images=crop,return_tensors="pt")
            item=rec.post_process_text_recognition(reader(pixel_values=inputs["pixel_values"]))[0]
            if item["text"] and math.isfinite(item["score"]):
                lines.append((int(pts[:,1].min()),int(pts[:,0].min()),
                              item["text"] if item["score"]>=.6 else "Not sure"))
        return "\n".join(line for _,_,line in sorted(lines)) or "Not sure"


def describe(image, prompt):
    import torch
    with lock,torch.inference_mode():
        proc,net=load("qwen35")
        image=image.copy()
        image.thumbnail((448,448))
        messages=[{"role":"user","content":[{"type":"image","image":image},
                  {"type":"text","text":(prompt[:2500] or "Describe the visible scene in one short sentence.")+" Be concise. Use only visible evidence. Do not infer location or identity. If unsure, say Not sure."}]}]
        batch=proc.apply_chat_template(messages,tokenize=True,add_generation_prompt=True,
                                      enable_thinking=False,return_tensors="pt",return_dict=True)
        batch=batch.to(net.device)
        try:
            tokens=net.generate(**batch,max_new_tokens=96,do_sample=False)
        except torch.cuda.OutOfMemoryError:
            batch=batch.to("cpu")
            net.cpu()
            torch.cuda.empty_cache()
            tokens=net.generate(**batch,max_new_tokens=96,do_sample=False)
        return proc.decode(tokens[0,batch["input_ids"].shape[1]:],skip_special_tokens=True).strip() or "Not sure"
