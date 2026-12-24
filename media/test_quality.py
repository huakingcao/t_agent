import unittest
from quality import QualityPolicy

class QualityTest(unittest.TestCase):
    def test_loss_requires_fresh_samples_and_cooldown(self):
        policy = QualityPolicy(0, 0)
        self.assertFalse(policy.sample(1, .2, .1, 2))
        for _ in range(20):
            self.assertFalse(policy.sample(1, .2, .1, 3))
        self.assertFalse(policy.sample(2, .2, .1, 4))
        self.assertTrue(policy.sample(3, .2, .1, 6))
        self.assertEqual((854,480,18),policy.preset)
        for i in range(4,7):policy.sample(i,.1,.5,6+i-3)
        self.assertEqual((854,480,18),policy.preset)
        policy.sample(7,.1,.5,12)
        self.assertEqual((640,360,12),policy.preset)
        for i in range(8,50):policy.sample(i,1,1,12+i)
        self.assertEqual((640,360,12),policy.preset)

    def test_recovery_is_slower_and_mixed_feedback_resets(self):
        policy = QualityPolicy(0, 0)
        for i in range(1,10):self.assertFalse(policy.sample(i,0,.1,i*2))
        self.assertTrue(policy.sample(10,0,.1,20))
        self.assertEqual((1920,1080,30),policy.preset)
        for i in range(11,30):policy.sample(i,0,.1,i*2)
        self.assertEqual((1920,1080,30),policy.preset)
        for i in range(30,33):policy.sample(i,.1,.1,i*2)
        self.assertEqual((1280,720,24),policy.preset)
        for i in range(33,42):policy.sample(i,0,.1,i*2)
        policy.sample(42,.02,.2,84)
        self.assertFalse(policy.sample(43,0,.1,86))
        self.assertEqual((1280,720,24),policy.preset)

    def test_manual_and_invalid_feedback_never_adapt(self):
        for mode in [1,2,3]:
            policy = QualityPolicy(mode,0);preset=policy.preset
            for i in range(100):self.assertFalse(policy.sample(i,.9,1,i*2))
            self.assertEqual(preset,policy.preset)
        policy=QualityPolicy(0,0)
        for fraction,rtt in [(float('nan'),1),(0,float('inf')),(-1,1),(2,1),(0,None),(0,-1)]:
            self.assertFalse(policy.sample(1,fraction,rtt,100))
        self.assertEqual((1280,720,24),policy.preset)

if __name__ == '__main__':unittest.main()
