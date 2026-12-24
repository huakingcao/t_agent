"""Negotiate the receiver's supported low-latency codecs in receiver order."""


def receiver_preferences(available, offered):
    names = []
    for codec in offered:
        name = codec.mimeType.lower()
        if name in ("video/h264", "video/vp8") and name not in names:
            names.append(name)
    result = [codec for name in names for codec in available
              if codec.mimeType.lower() == name]
    if not result:
        raise ValueError("No supported desktop video codec")
    # aiortc associates RTX with each negotiated primary payload, when offered.
    result.extend(codec for codec in available if codec.mimeType.lower() == "video/rtx")
    return result
