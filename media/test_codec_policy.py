import unittest
from types import SimpleNamespace
from codec_policy import receiver_preferences


def codec(name, profile=None):
    return SimpleNamespace(mimeType="video/" + name, profile=profile)


class ReceiverPreferencesTest(unittest.TestCase):
    def setUp(self):
        self.vp8 = codec("VP8")
        self.h264 = codec("H264", "baseline")
        self.high = codec("H264", "high")
        self.rtx = codec("rtx")
        self.available = [self.vp8, self.rtx, self.h264, self.high]

    def test_hardware_h264_receiver_keeps_both_profiles(self):
        self.assertEqual(receiver_preferences(self.available, [codec("H264"), codec("VP8")]),
                         [self.h264, self.high, self.vp8, self.rtx])

    def test_software_receiver_prefers_vp8(self):
        self.assertEqual(receiver_preferences(self.available, [codec("VP8"), codec("H264")]),
                         [self.vp8, self.h264, self.high, self.rtx])

    def test_missing_h264_still_has_a_real_codec(self):
        self.assertEqual(receiver_preferences(self.available, [codec("VP8")]), [self.vp8, self.rtx])

    def test_duplicates_and_unknown_codecs_do_not_displace_primary(self):
        self.assertEqual(receiver_preferences(self.available, [codec("AV1"), codec("vp8"), codec("VP8")]),
                         [self.vp8, self.rtx])

    def test_no_supported_codec_is_rejected(self):
        for offered in ([], [codec("AV1")], [codec("rtx")]):
            with self.assertRaisesRegex(ValueError, "No supported"):
                receiver_preferences(self.available, offered)


if __name__ == '__main__':
    unittest.main()
