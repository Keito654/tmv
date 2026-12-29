using System.Buffers.Binary;
using System.Net.WebSockets;
using System.Numerics;
using System.Text;
using Microsoft.AspNetCore.Http.Features;

namespace Tmv;

/// <summary>
/// WebSocketの握手（RFC 6455）。ASP.NET CoreのWebSocketsはSHA-1の計算にOSの暗号ライブラリを使い、
/// LinuxではOpenSSLの読み込みだけでメモリが約4 MB増えて起動も遅くなるので、握手だけを自前で行う。
/// </summary>
internal static class WebSocketHandshake
{
    /// <summary>WebSocketの要求なら、応答の計算に使うキー。そうでなければ <c>null</c>。</summary>
    public static string? RequestKey(HttpContext context)
    {
        var headers = context.Request.Headers;
        return context.Features.Get<IHttpUpgradeFeature>() is { IsUpgradableRequest: true }
            && string.Equals(headers.Upgrade, "websocket", StringComparison.OrdinalIgnoreCase)
            && headers.SecWebSocketVersion == "13"
            && headers.SecWebSocketKey is [{ Length: 24 } key]
            ? key
            : null;
    }

    public static async Task<WebSocket> AcceptAsync(HttpContext context, string key)
    {
        var headers = context.Response.Headers;
        headers.Connection = "Upgrade";
        headers.Upgrade = "websocket";
        headers.SecWebSocketAccept = AcceptKey(key);
        var stream = await context.Features.GetRequiredFeature<IHttpUpgradeFeature>().UpgradeAsync();
        return WebSocket.CreateFromStream(
            stream, new WebSocketCreationOptions { IsServer = true, KeepAliveInterval = TimeSpan.Zero });
    }

    private static string AcceptKey(string key) =>
        Convert.ToBase64String(Sha1(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));

    /// <summary>握手の手順が求めるだけで、秘密を守る用途ではない。</summary>
    private static byte[] Sha1(ReadOnlySpan<byte> message)
    {
        var padded = new byte[((message.Length + 8) / 64 * 64) + 64];
        message.CopyTo(padded);
        padded[message.Length] = 0x80;
        BinaryPrimitives.WriteUInt64BigEndian(padded.AsSpan(padded.Length - 8), (ulong)message.Length * 8);

        Span<uint> hash = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0];
        Span<uint> w = stackalloc uint[80];
        for (var offset = 0; offset < padded.Length; offset += 64)
        {
            for (var i = 0; i < 80; i++)
            {
                w[i] = i < 16
                    ? BinaryPrimitives.ReadUInt32BigEndian(padded.AsSpan(offset + (i * 4)))
                    : BitOperations.RotateLeft(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
            }

            var (a, b, c, d, e) = (hash[0], hash[1], hash[2], hash[3], hash[4]);
            for (var i = 0; i < 80; i++)
            {
                var (f, k) = (i / 20) switch
                {
                    0 => ((b & c) | (~b & d), 0x5A827999u),
                    1 => (b ^ c ^ d, 0x6ED9EBA1u),
                    2 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDCu),
                    _ => (b ^ c ^ d, 0xCA62C1D6u),
                };
                (a, b, c, d, e) = (BitOperations.RotateLeft(a, 5) + f + e + k + w[i], a, BitOperations.RotateLeft(b, 30), c, d);
            }

            hash[0] += a;
            hash[1] += b;
            hash[2] += c;
            hash[3] += d;
            hash[4] += e;
        }

        var result = new byte[20];
        for (var i = 0; i < hash.Length; i++)
        {
            BinaryPrimitives.WriteUInt32BigEndian(result.AsSpan(i * 4), hash[i]);
        }

        return result;
    }
}
