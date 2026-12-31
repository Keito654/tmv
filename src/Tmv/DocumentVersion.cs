using System.Buffers;

namespace Tmv;

/// <summary>文書の内容だけから決まる版。HTTPの <c>ETag</c> の形で表す。</summary>
internal static class DocumentVersion
{
    /// <summary>ファイルがないか、開けないとき。</summary>
    public const string Unreadable = "\"unreadable\"";

    /// <summary>内容を <paramref name="destination"/> に写しながら、版を求める。</summary>
    public static async Task<string> CopyAsync(Stream content, Stream destination)
    {
        var hash = 14695981039346656037;
        // 毎回確保すると、保存のたびにメモリが増える。
        var buffer = ArrayPool<byte>.Shared.Rent(16 * 1024);
        try
        {
            int length;
            while ((length = await content.ReadAsync(buffer)) > 0)
            {
                hash = AddTo(hash, buffer.AsSpan(0, length));
                await destination.WriteAsync(buffer.AsMemory(0, length));
            }
        }
        finally
        {
            ArrayPool<byte>.Shared.Return(buffer);
        }

        return $"\"{hash:x16}\"";
    }

    /// <summary>
    /// FNV-1a。SHA-256などは、LinuxではOpenSSLの読み込みだけでメモリが約4 MB増える。
    /// 非同期メソッドの中で計算すると、1バイトごとに途中の値をメモリに書き戻し、約2倍の時間がかかる。
    /// </summary>
    private static ulong AddTo(ulong hash, ReadOnlySpan<byte> content)
    {
        foreach (var value in content)
        {
            hash = (hash ^ value) * 1099511628211;
        }

        return hash;
    }
}
