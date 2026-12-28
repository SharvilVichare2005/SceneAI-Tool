from benchmark.run import score
from evaluation import Region


def box(confidence=None, edge=1):
    return Region(label="bus", confidence=confidence, x_min=0, x_max=edge, y_min=0, y_max=1)


def test_duplicate_and_negative_count_once_each():
    frames = [([box()], [box(.8), box(.7)]), ([], [box(.9)])]
    result = score(frames, "bus", .5)
    assert result == dict(truth=1, predictions=3, tp=1, ap=.5, precision=1/3, recall=1, f1=.5)


def test_iou_boundary_and_empty_predictions():
    frames = [([box()], [box(.8, .5)])]
    assert score(frames, "bus", .5)["ap"] == 1
    assert score(frames, "bus", .55)["ap"] == 0
    assert score([([box()], [])], "bus", .5)["ap"] == 0
    assert score(frames, "person", .5)["ap"] is None
