"""Fast supervised crop classifier. The ONNX detector supplies proposals at inference."""
import cv2
import numpy as np
from image_utils import decode_image


def features(image, box):
    h,w = image.shape[:2]
    l,t = int(w*box["x_min"]),int(h*box["y_min"])
    r,b = max(l+1,round(w*box["x_max"])),max(t+1,round(h*box["y_max"]))
    patch = cv2.resize(image[t:b,l:r],(32,32),interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(patch,cv2.COLOR_BGR2GRAY)
    dx = cv2.Sobel(gray,cv2.CV_32F,1,0)
    dy = cv2.Sobel(gray,cv2.CV_32F,0,1)
    mag,angle = cv2.cartToPolar(dx,dy)
    bins = (angle*(8/np.pi)).astype(int)%8
    vector = []
    for i in range(0,32,8):
        for j in range(0,32,8):
            roi = np.s_[i:i+8,j:j+8]
            hist = np.bincount(bins[roi].ravel(),mag[roi].ravel(),minlength=8)
            vector.extend(hist/(1+hist.sum()))
            vector.extend(patch[roi].mean(axis=(0,1))/255)
    return np.asarray(vector,dtype=np.float32)


def fit(job, run, directory, check):
    # Decode each image once. Epochs reuse the feature matrix, never raw images.
    split = max(1,min(len(job.samples)-1,round(len(job.samples)*(1-job.validation))))
    labels = sorted({b.label for s in job.samples[:split] for b in s.boxes})
    ids = {name:i for i,name in enumerate(labels)}
    train,valid = [],[]
    for i,sample in enumerate(job.samples):
        check()
        image = decode_image(sample.image_url)[1]
        for box in sample.boxes:
            check()
            (train if i<split else valid).append((features(image,box.model_dump()),ids.get(box.label,-1)))
    x,y = map(np.asarray,zip(*train))
    vx,vy = map(np.asarray,zip(*valid))
    mean = x.mean(axis=0)
    scale = x.std(axis=0)+.06
    x = (x-mean)/scale
    vx = (vx-mean)/scale
    centers = np.array([x[y==k].mean(axis=0) for k in range(len(labels))])
    # Learn per-class centers with robust reweighting of outlying samples.
    for epoch in range(job.epochs):
        for k in range(len(labels)):
            check()
            cluster = x[y==k]
            dist = np.mean((cluster-centers[k])**2,axis=1)
            centers[k] = np.average(cluster,axis=0,weights=1/(.1+dist))
        run["epoch"] = epoch+1
    radii = np.array([max(.28,2*np.mean((x[y==k]-c)**2)) for k,c in enumerate(centers)])
    scores = similarities(vx,centers,radii)
    accuracy = float(np.mean((scores.argmax(axis=1)==vy) & (scores.max(axis=1)>=.25)))
    check()
    weights = directory/"weights"
    weights.mkdir(parents=True,exist_ok=True)
    np.savez_compressed(weights/"head.npz",labels=labels,mean=mean,scale=scale,
                        centers=centers,radii=radii)
    run.update(status="completed",crop_accuracy=accuracy,validation_boxes=len(valid))


def similarities(x,centers,radii):
    d = np.sum(x*x,axis=1)[:,None]+np.sum(centers*centers,axis=1)-2*x@centers.T
    return np.exp(-np.maximum(d,0)/(x.shape[1]*radii))


def predict(path,image,confidence):
    from compact import detect
    boxes = detect(image,"",.15,"onnx")
    if not boxes:
        return {"objects":[]}
    x = np.array([features(image,b) for b in boxes])
    with np.load(path,allow_pickle=False) as head:
        scores = similarities((x-head["mean"])/head["scale"],head["centers"],head["radii"])
        labels = head["labels"]
    result = []
    for box,row in zip(boxes,scores):
        k = row.argmax()
        score = min(float(row[k]),box["confidence"])
        if score>=confidence:
            result.append(dict(box,label=str(labels[k]),confidence=score,sources=["scene-fast"]))
    return {"objects":result}
