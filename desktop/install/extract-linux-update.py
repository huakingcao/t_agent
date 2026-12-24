"""Bounded Linux update extraction; never follows archive-created directories."""
import os
import stat
import sys
import tarfile
from pathlib import Path, PurePosixPath

MAX_ENTRIES = 100000
MAX_BYTES = 3 * 1024 * 1024 * 1024
MAX_FILE_BYTES = 512 * 1024 * 1024


def relative_name(value):
    if not isinstance(value, str) or not value or "\\" in value or any(ord(c) < 32 for c in value):
        raise ValueError("Invalid update archive path")
    result = PurePosixPath(value)
    if result.is_absolute() or ".." in result.parts:
        raise ValueError("Update archive escapes staging")
    return result


def real_parents(root, relative):
    current = root
    for part in relative.parts:
        current = current / part
        try:
            info = current.lstat()
        except FileNotFoundError:
            current.mkdir(mode=0o755)
            continue
        if not stat.S_ISDIR(info.st_mode):
            raise ValueError("Update entry traverses a link or non-directory")


def extract(archive, output):
    root = Path(output)
    info = root.lstat()
    if not stat.S_ISDIR(info.st_mode) or root.resolve() != root.absolute() or any(root.iterdir()):
        raise ValueError("Update staging must be an empty real directory")
    seen = set()
    total = 0
    with tarfile.open(archive, "r:*") as source:
        for index, entry in enumerate(source):
            if index >= MAX_ENTRIES:
                raise ValueError("Update archive has too many entries")
            name = relative_name(entry.name)
            if str(name) == ".":
                if not entry.isdir():
                    raise ValueError("Invalid update root entry")
                continue
            if name in seen:
                raise ValueError("Duplicate update archive entry")
            seen.add(name)
            total += entry.size
            if entry.size < 0 or entry.size > MAX_FILE_BYTES or total > MAX_BYTES:
                raise ValueError("Update archive exceeds size limits")
            target = root.joinpath(*name.parts)
            real_parents(root, name.parent)
            if entry.isdir():
                # A file may have caused this parent directory to be created.
                try:
                    target.mkdir(mode=0o755)
                except FileExistsError:
                    if not stat.S_ISDIR(target.lstat().st_mode):
                        raise ValueError("Update directory replaces a link or file")
                os.chmod(target, 0o755)
            elif entry.issym():
                link = entry.linkname
                if not link or "\\" in link or any(ord(c) < 32 for c in link) or PurePosixPath(link).is_absolute():
                    raise ValueError("Invalid update symbolic link")
                resolved = (target.parent / link).resolve()
                if resolved != root and root not in resolved.parents:
                    raise ValueError("Update symbolic link escapes staging")
                os.symlink(link, target)
            elif entry.isfile():
                content = source.extractfile(entry)
                if content is None:
                    raise ValueError("Missing update file content")
                mode = 0o755 if entry.mode & 0o111 else 0o644
                descriptor = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
                with content, os.fdopen(descriptor, "wb") as destination:
                    remaining = entry.size
                    while remaining:
                        data = content.read(min(1024 * 1024, remaining))
                        if not data:
                            raise ValueError("Truncated update file")
                        destination.write(data)
                        remaining -= len(data)
                    destination.flush()
                    os.fsync(destination.fileno())
            else:
                raise ValueError("Update devices, hard links and special entries are not supported")
    for directory, children, _ in os.walk(root, topdown=False, followlinks=False):
        descriptor = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            os.fsync(descriptor)
        finally:
            os.close(descriptor)
    return len(seen)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: extract-linux-update.py ARCHIVE EMPTY_STAGING_DIRECTORY")
    # tarfile parses extension metadata before yielding a member. Keep even
    # malicious PAX metadata bounded in the isolated extraction subprocess.
    import resource
    resource.setrlimit(resource.RLIMIT_AS, (512 * 1024 * 1024, 512 * 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_CPU, (180, 180))
    print("Validated and durably extracted update entries:", extract(sys.argv[1], sys.argv[2]))
