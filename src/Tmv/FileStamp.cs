using System.ComponentModel;
using System.Runtime.InteropServices;

namespace Tmv;

/// <summary>ファイルを開かずに調べた状態。どれかが違えば、保存されたかもしれない。</summary>
/// <param name="Path">シンボリックリンクなら、最後のリンク先。</param>
/// <param name="Mode">Windowsでは、いつも同じ値になる。</param>
internal readonly partial record struct FileStamp(string Path, DateTime SavedAt, long Length, UnixFileMode Mode)
{
    private const int FileNotFound = 2;
    private const int PathNotFound = 3;

    /// <summary>ファイルがなければ <c>null</c>。</summary>
    public static FileStamp? Of(string path)
    {
        try
        {
            var target = TargetOf(path);
            if (OperatingSystem.IsWindows())
            {
                return FromFolder(target);
            }

            var file = new FileInfo(target);
            return new FileStamp(target, file.LastWriteTimeUtc, file.Length, file.UnixFileMode);
        }
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
    }

    /// <summary>シンボリックリンクなら、最後のリンク先。</summary>
    public static string TargetOf(string path) => File.ResolveLinkTarget(path, returnFinalTarget: true)?.FullName ?? path;

    /// <summary>
    /// ファイルではなく、フォルダーに書かれている情報を読む。<see cref="FileInfo"/> でも、調べる一瞬だけ
    /// ファイルが開き、そこに重なった置き換えが失敗する。
    /// </summary>
    private static FileStamp? FromFolder(string path)
    {
        // 長いパスも調べられる形にする。
        var name = path.StartsWith(@"\\", StringComparison.Ordinal) ? $@"\\?\UNC\{path[2..]}" : $@"\\?\{path}";
        var search = FindFirstFile(name, out var found);
        if (search == -1)
        {
            var error = Marshal.GetLastPInvokeError();
            return error is FileNotFound or PathNotFound
                ? null
                : throw new IOException(Marshal.GetPInvokeErrorMessage(error), new Win32Exception(error));
        }

        _ = FindClose(search);
        return new FileStamp(path, DateTime.FromFileTimeUtc(found.SavedAt), ((long)found.LengthHigh << 32) | found.LengthLow, default);
    }

    [LibraryImport("kernel32", EntryPoint = "FindFirstFileW", SetLastError = true, StringMarshalling = StringMarshalling.Utf16)]
    private static partial nint FindFirstFile(string path, out FindData found);

    [LibraryImport("kernel32")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool FindClose(nint search);

    /// <summary><c>WIN32_FIND_DATAW</c>。</summary>
    [StructLayout(LayoutKind.Explicit, Size = 592)]
    private struct FindData
    {
        [FieldOffset(20)]
        public long SavedAt;

        [FieldOffset(28)]
        public uint LengthHigh;

        [FieldOffset(32)]
        public uint LengthLow;
    }
}
