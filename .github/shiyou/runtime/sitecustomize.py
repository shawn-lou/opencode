"""Local imports and socket checks for shiyou's private embedded CPython."""
import ipaddress
import os
import socket
import sys

ranges = [ipaddress.ip_network(value) for value in
          ("127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "::1/128", "fc00::/7")]


def check_address(address):
    host = address[0]
    if host == "localhost":
        return
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        # CPython converts the destination of a direct socket.connect after the
        # audit event. Refuse unresolved names here. create_connection resolves first.
        raise PermissionError("shiyou: use a resolved intranet address") from None
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    if not any(ip in subnet for subnet in ranges):
        raise PermissionError("shiyou: public network disabled")


def intranet(event, args):
    if event in ("socket.connect", "socket.sendto", "socket.sendmsg"):
        sock, address = args[:2]
        if address and sock.family in (socket.AF_INET, socket.AF_INET6):
            check_address(address)


sys.addaudithook(intranet)
sys.dont_write_bytecode = True
if sys.argv and not sys.argv[0].startswith("-"):
    sys.path.append(os.path.dirname(os.path.abspath(sys.argv[0])))
sys.path.append(os.getcwd())
