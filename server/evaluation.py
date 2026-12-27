"""Confidence-ordered one-to-one box matching at a selected IoU threshold."""
from collections import Counter, defaultdict
from pydantic import BaseModel, Field, model_validator


class Region(BaseModel):
    label: str = Field(min_length=1, max_length=200)
    x_min: float = Field(ge=0, le=1)
    y_min: float = Field(ge=0, le=1)
    x_max: float = Field(ge=0, le=1)
    y_max: float = Field(ge=0, le=1)
    confidence: float | None = Field(default=None, ge=0, le=1)

    @model_validator(mode="after")
    def validate_bounds(self):
        self.label = self.label.strip()
        if not self.label or self.x_min >= self.x_max or self.y_min >= self.y_max:
            raise ValueError("Invalid box")
        return self

    def overlap(self, other):
        w = min(self.x_max,other.x_max)-max(self.x_min,other.x_min)
        h = min(self.y_max,other.y_max)-max(self.y_min,other.y_min)
        if w<=0 or h<=0:
            return 0
        total=sum((r.x_max-r.x_min)*(r.y_max-r.y_min) for r in (self,other))
        return w*h/(total-w*h)


class Frame(BaseModel):
    index: int = Field(ge=0)
    truth: list[Region] = Field(max_length=500)
    predictions: list[Region] = Field(max_length=500)


class Evaluation(BaseModel):
    iou: float = Field(default=0.5,ge=0.1,le=1)
    frames: list[Frame] = Field(min_length=1,max_length=1000)

    @model_validator(mode="after")
    def work_limit(self):
        if sum(len(f.truth)*len(f.predictions) for f in self.frames)>3000000:
            raise ValueError("Evaluate fewer boxes per request")
        return self


def metrics(counts):
    tp,fp,fn = (counts[k] for k in ("tp","fp","fn"))
    return dict(tp=tp,fp=fp,fn=fn,precision=tp/(tp+fp) if tp+fp else None,
                recall=tp/(tp+fn) if tp+fn else None,
                f1=2*tp/(2*tp+fp+fn) if tp+fp+fn else None)


def evaluate(request: Evaluation):
    total=Counter()
    classes=defaultdict(Counter)
    results=[]
    for frame in request.frames:
        available=list(frame.truth)
        counts=Counter()
        extra=[]
        for box in sorted(frame.predictions,key=lambda b:b.confidence or 0,reverse=True):
            candidates=((box.overlap(b),i) for i,b in enumerate(available) if box.label==b.label)
            score,index=max(candidates,default=(0,-1))
            if score>=request.iou:
                available.pop(index)
                kind="tp"
            else:
                extra.append(box)
                kind="fp"
            counts[kind]+=1
            classes[box.label][kind]+=1
        for b in available:
            classes[b.label]["fn"]+=1
            counts["fn"]+=1
        total.update(counts)
        results.append(dict(index=frame.index,missed=available,extra=extra,**metrics(counts)))
    return dict(overall=metrics(total),classes=[dict(label=k,**metrics(v)) for k,v in sorted(classes.items())],images=results)
