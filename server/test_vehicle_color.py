import numpy as np
from matching import score_color_crop


def test_blue_car_body_vs_glass_and_plates():
    car = np.full((80, 120, 3), 220, dtype=np.uint8)
    blue = (196, 74, 28)
    car[9:36] = blue
    car[54:61, 44:76] = blue
    assert score_color_crop(car, "blue") > .12
    assert score_color_crop(car, "blue", "car") == 0
    assert score_color_crop(car, "white", "car") > .12
    car[39:64, 12:106] = blue
    assert score_color_crop(car, "blue", "car") > .12
    assert score_color_crop(car, "white", "car") == 0


def test_blue_tint_and_adjacent_car_are_insufficient():
    car = np.full((45, 64, 3), (186, 155, 130), dtype=np.uint8)
    car[:, :10] = (199, 44, 21)
    assert score_color_crop(car, "blue", "car") == 0
    assert score_color_crop(car[:8], "blue", "car") == 0

def test_isolated_blue_patch_does_not_establish_paint():
    car = np.full((100, 100, 3), 185, dtype=np.uint8)
    car[48:68, 20:80] = (190, 80, 20)
    assert score_color_crop(car, "blue", "car") == 0
