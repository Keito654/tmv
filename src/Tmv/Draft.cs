namespace Tmv;

/// <summary>標準入力で受け取った、元のファイルにまだ保存されていない内容。</summary>
/// <param name="FileSavedAt">
/// 標準入力を読む前の、元のファイルの更新日時。まだなければ <see cref="DateTime.MinValue"/>、
/// 元のファイルを指定していなければ <c>null</c>。
/// </param>
internal sealed record Draft(byte[] Content, DateTime? FileSavedAt)
{
    /// <summary>標準入力を最後まで読む。</summary>
    public static Draft ReadInput(DateTime? fileSavedAt)
    {
        using var input = new FileStream(Console.OpenStandardInputHandle(), FileAccess.Read, bufferSize: 0);
        using var content = new MemoryStream();
        input.CopyTo(content);
        return new Draft(content.ToArray(), fileSavedAt);
    }
}
