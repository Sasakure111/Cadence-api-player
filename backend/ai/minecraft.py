import socket
import struct
from dataclasses import dataclass

from config import settings

PACKET_AUTH = 3
PACKET_COMMAND = 2

DANGEROUS_PREFIXES = (
    "stop",
    "op ",
    "deop ",
    "ban ",
    "ban-ip ",
    "pardon ",
    "pardon-ip ",
    "save-off",
    "whitelist ",
)


@dataclass(frozen=True)
class RconConfig:
    host: str
    port: int
    password: str
    timeout: float
    allow_dangerous: bool = False


class RconError(RuntimeError):
    pass


class MinecraftRcon:
    def __init__(self, config: RconConfig) -> None:
        self.config = config
        self._request_id = 1000

    def command(self, command: str) -> str:
        command = command.strip()
        if command.startswith("/"):
            command = command[1:]
        if not command:
            raise RconError("Command is empty.")
        self._guard_command(command)

        with socket.create_connection((self.config.host, self.config.port), timeout=self.config.timeout) as sock:
            sock.settimeout(self.config.timeout)
            self._send_packet(sock, PACKET_AUTH, self.config.password)
            auth_id, _packet_type, _body = self._read_packet(sock)
            if auth_id == -1:
                raise RconError("RCON authentication failed. Check MC_RCON_PASSWORD.")

            self._send_packet(sock, PACKET_COMMAND, command)
            response_id, _packet_type, body = self._read_packet(sock)
            if response_id == -1:
                raise RconError("RCON command failed.")
            return body or "(command accepted; server returned no text)"

    def _guard_command(self, command: str) -> None:
        if self.config.allow_dangerous:
            return
        lowered = command.lower()
        if lowered in {"stop", "save-off"} or lowered.startswith(DANGEROUS_PREFIXES):
            raise RconError(
                "Blocked a potentially disruptive command. Set MC_RCON_ALLOW_DANGEROUS=true if you really want to allow it."
            )

    def _send_packet(self, sock: socket.socket, packet_type: int, body: str) -> None:
        self._request_id += 1
        payload = struct.pack("<ii", self._request_id, packet_type) + body.encode("utf-8") + b"\x00\x00"
        sock.sendall(struct.pack("<i", len(payload)) + payload)

    def _read_packet(self, sock: socket.socket) -> tuple[int, int, str]:
        length_data = self._recv_exact(sock, 4)
        length = struct.unpack("<i", length_data)[0]
        if length < 10:
            raise RconError(f"Malformed RCON response length: {length}")
        payload = self._recv_exact(sock, length)
        request_id, packet_type = struct.unpack("<ii", payload[:8])
        body = payload[8:-2].decode("utf-8", errors="replace")
        return request_id, packet_type, body

    def _recv_exact(self, sock: socket.socket, size: int) -> bytes:
        chunks = bytearray()
        while len(chunks) < size:
            chunk = sock.recv(size - len(chunks))
            if not chunk:
                raise RconError("RCON connection closed unexpectedly.")
            chunks.extend(chunk)
        return bytes(chunks)


def run_command(command: str) -> str:
    if not settings.mc_rcon_password:
        raise RconError("MC_RCON_PASSWORD is not configured.")
    config = RconConfig(
        host=settings.mc_rcon_host,
        port=settings.mc_rcon_port,
        password=settings.mc_rcon_password,
        timeout=settings.mc_rcon_timeout,
        allow_dangerous=settings.mc_rcon_allow_dangerous,
    )
    return MinecraftRcon(config).command(command)


def command_result(command: str) -> dict[str, object]:
    try:
        response = run_command(command)
    except Exception as exc:
        return {"ok": False, "error": str(exc), "command": command}
    return {"ok": True, "command": command, "response": response}
