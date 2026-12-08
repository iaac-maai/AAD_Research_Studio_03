from concrete_evidence.lazy import Lazy


class Fake:
    made = 0

    def __init__(self):
        Fake.made += 1

    def predict(self, x):
        return x * 2

    def other(self):
        return "ok"


def test_loads_on_first_use_and_frees_after_predict():
    Fake.made = 0
    m = Lazy(Fake, release_after=("predict",))
    assert Fake.made == 0
    assert m.predict(2) == 4
    assert m._obj is None  # freed straight after predict
    assert m.predict(3) == 6
    assert Fake.made == 2


def test_stays_loaded_until_release():
    Fake.made = 0
    m = Lazy(Fake)
    assert m.other() == "ok" and m.other() == "ok"
    assert Fake.made == 1
    m.release()
    assert m._obj is None
    m.release()  # twice is fine
