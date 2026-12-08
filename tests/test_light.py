import numpy as np

from concrete_evidence.light import fix_light


def _photo(level):
    rng = np.random.default_rng(1)
    img = np.full((120, 160, 3), level, np.uint8)
    img[:, 40:46] = min(255, level + 40)  # a bar, a little lighter than the background
    return np.clip(img + rng.normal(0, 20, img.shape), 0, 255).astype(np.uint8)


def test_a_good_photo_goes_through_untouched():
    img = _photo(140)
    out, info = fix_light(img)
    assert out is img and info["corrected"] is False


def test_a_dark_photo_is_lifted():
    img = _photo(20)
    out, info = fix_light(img)
    assert info["corrected"] is True
    assert out.mean() > img.mean()
    assert out.shape == img.shape
