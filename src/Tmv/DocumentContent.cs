using System.Buffers;

namespace Tmv;

/// <summary>メモリに読み終えた文書。ファイルは、もう開いていない。</summary>
internal sealed class DocumentContent : IDisposable
{
    /// <summary>ファイルがないか、開けないときの版。</summary>
    public const string UnreadableVersion = "\"unreadable\"";

    private readonly byte[]? rented;

    private DocumentContent(ReadOnlyMemory<byte> bytes, byte[]? rented)
    {
        (Bytes, this.rented) = (bytes, rented);
        Version = VersionOf(bytes.Span);
    }

    public ReadOnlyMemory<byte> Bytes { get; }

    /// <summary>内容だけから決まる版。HTTPの <c>ETag</c> の形で表す。</summary>
    public string Version { get; }

    public static DocumentContent Of(Draft draft) => new(draft.Content, rented: null);

    /// <summary>
    /// 一度に読んで、すぐに閉じる。Windowsでは、ファイルを開いている間、一時ファイルで置き換える
    /// エディターの保存が失敗する。
    /// </summary>
    public static async Task<DocumentContent> ReadAsync(string path, string documentPath)
    {
        // 毎回確保すると、保存のたびにメモリが増える。
        var buffer = Array.Empty<byte>();
        var length = 0;
        await using (var file = LocalFile.OpenRead(path, documentPath))
        {
            // 最後まで読んだことを確かめられるように、大きさより1バイト多く用意する。
            Resize(ref buffer, 0, checked((int)file.Length + 1));
            while (await file.ReadAsync(buffer.AsMemory(length)) is > 0 and var read)
            {
                length += read;
                if (length == buffer.Length)
                {
                    Resize(ref buffer, length, checked(length * 2));
                }
            }
        }

        return new DocumentContent(buffer.AsMemory(0, length), buffer);
    }

    public void Dispose()
    {
        if (rented is not null)
        {
            ArrayPool<byte>.Shared.Return(rented);
        }
    }

    private static void Resize(ref byte[] buffer, int length, int size)
    {
        var larger = ArrayPool<byte>.Shared.Rent(size);
        buffer.AsSpan(0, length).CopyTo(larger);
        ArrayPool<byte>.Shared.Return(buffer);
        buffer = larger;
    }

    private static string VersionOf(ReadOnlySpan<byte> bytes)
    {
        // FNV-1a。SHA-256などは、LinuxではOpenSSLの読み込みだけでメモリが約4 MB増える。
        var hash = 14695981039346656037;
        foreach (var value in bytes)
        {
            hash = (hash ^ value) * 1099511628211;
        }

        return $"\"{hash:x16}\"";
    }
}
