"""Resolution policy driven by fresh receiver RTCP reports; manual choices remain fixed."""
import math


class QualityPolicy:
    AUTO = ((640, 360, 12), (854, 480, 18), (1280, 720, 24), (1920, 1080, 30))
    MANUAL = {1: (1920, 1080, 30), 2: (1280, 720, 24), 3: (854, 480, 12)}

    def __init__(self, quality, now):
        if type(quality) is not int or quality not in range(4):
            raise ValueError("Invalid quality mode")
        self.quality = quality
        self.level = 2
        self.changed_at = now
        self.last_report = None
        self.bad = self.good = 0

    @property
    def preset(self):
        return self.MANUAL.get(self.quality, self.AUTO[self.level])

    def sample(self, report_id, fraction_lost, rtt, now):
        # Missing/stale feedback must not masquerade as healthy bandwidth.
        if self.quality or report_id is None or report_id == self.last_report:
            return False
        if not isinstance(fraction_lost, (float, int)) or not math.isfinite(fraction_lost) or not 0 <= fraction_lost <= 1:
            return False
        if rtt is None or not isinstance(rtt, (float, int)) or not math.isfinite(rtt) or not 0 <= rtt <= 120:
            return False
        self.last_report = report_id
        if fraction_lost >= 0.05 or rtt >= 0.35:
            self.bad += 1
            self.good = 0
        elif fraction_lost <= 0.01 and rtt <= 0.18:
            self.good += 1
            self.bad = 0
        else:
            self.bad = self.good = 0
        target = self.level
        if self.bad >= 3 and now - self.changed_at >= 6:
            target = max(0, self.level - 1)
        elif self.good >= 10 and now - self.changed_at >= 20:
            target = min(len(self.AUTO) - 1, self.level + 1)
        if target == self.level:
            return False
        self.level = target
        self.changed_at = now
        self.bad = self.good = 0
        return True
