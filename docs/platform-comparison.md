# SceneAI workflow guide

The reference set mixes hosted services, desktop applications, frameworks and model libraries. This is a comparison of public functionality. It does not imply source compatibility or an exhaustive audit of proprietary systems.

| Reference | Corresponding SceneAI workflow | Scope |
|---|---|---|
| [Roboflow](https://docs.roboflow.com/datasets/versions/dataset-versions/image-augmentation) | Prepare, Versions | Repeatable splitting and training-only horizontal flips. No hosted deployment service. |
| [CVAT](https://docs.cvat.ai/docs/dataset_management/formats/format-coco/) | Annotate, Prepare | COCO detection and simple polygon import. Multipart masks, keypoints and RLE are outside this importer. |
| [Supervisely](https://docs.supervisely.com/neural-networks/model-evaluation-benchmark) | Evaluate, Compare | Class-level precision, recall, F1 and error drill-down at one threshold. |
| [Ultralytics](https://docs.ultralytics.com/platform/) | Training, Prepare | Model training, downloadable checkpoints and a YOLO detection ZIP. |
| [FiftyOne](https://docs.voxel51.com/api/fiftyone.utils.eval.detection.html) | Health, Evaluate | Duplicate checks, image filtering and unmatched prediction inspection. |
| [Label Studio](https://github.com/HumanSignal/label-studio) | Review | Filtering, tags, notes and approvals. No team assignment or consensus service. |
| [X-AnyLabeling](https://github.com/CVHub520/X-AnyLabeling) and [AnyLabeling](https://github.com/vietanhdev/anylabeling) | Annotate, Analysis | Model selection, boxes, polygons and click masks. |
| [Make Sense](https://github.com/SkalskiP/make-sense) | Local browser workspace | Image import and local annotation export. |
| [Moondream](https://github.com/m87-labs/moondream) | Analysis and mobile | Visual questions, image descriptions, detection and pointing. |
| [Supervision](https://github.com/roboflow/supervision) | Video | Sampled-frame association by overlap. No identity re-identification. |

## Import, split and export

1. Upload the source images to a project, then choose **Prepare**. Import a COCO annotations JSON under 10 MB. Each filename must identify exactly one uploaded image or its SceneAI export filename. Use matching aspect ratios. Imported changes preserve prior labels, skip identical geometry and return the affected images to review.
2. Scan the collection in **Health**. Only scanned files with the same exact hash are grouped automatically. Inspect near duplicates manually before splitting. Review labels and approve representative negative images with no objects.
3. Select validation and test percentages. For two images use 0% test. The split seed and image identities determine which groups go into each set. Changing the seed changes the membership. These settings apply to the exported dataset. The existing in-app trainer has its own validation split.
4. Optionally add mirrored training examples. Avoid flips for text or direction-sensitive classes. Download the ZIP and extract it before pointing a detector trainer to data.yaml. The archive includes class names, normalized boxes and a manifest. Building it uses browser memory.

## Evaluate and review

Select **Evaluate** and choose a detector or a completed checkpoint. Set the confidence cutoff and IoU. Prefer approved images that were held out during training. Predictions are matched in descending confidence order to one unused reference box of the same class. Polygon evaluation uses its bounding box.

The API accepts POST /evaluate with frames containing index, truth and predictions. Coordinates are normalized. It accepts up to 1,000 frames, 500 boxes per list and three million pair comparisons per call, subject to server request and rate limits. Metrics with a zero denominator display a dash. These scores measure performance at the chosen thresholds and are distinct from average precision across a range of thresholds.

Select an error class and inspect extra detections in orange and missed labels in dashed cyan. Export the JSON report before leaving this view. Select an image for correction and rerun after saving. Evaluating on the model’s own uncorrected predictions is circular and does not measure generalization.
