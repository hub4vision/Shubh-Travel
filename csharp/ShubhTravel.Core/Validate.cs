using System.Text.RegularExpressions;

namespace ShubhTravel.Core;

// Faithful C# port of server/validate.js – Indian ID format/checksum validation and contact validation.
public static class Validate
{
    static readonly int[][] Dm = {
        new[]{0,1,2,3,4,5,6,7,8,9}, new[]{1,2,3,4,0,6,7,8,9,5}, new[]{2,3,4,0,1,7,8,9,5,6}, new[]{3,4,0,1,2,8,9,5,6,7},
        new[]{4,0,1,2,3,9,5,6,7,8}, new[]{5,9,8,7,6,0,4,3,2,1}, new[]{6,5,9,8,7,1,0,4,3,2}, new[]{7,6,5,9,8,2,1,0,4,3},
        new[]{8,7,6,5,9,3,2,1,0,4}, new[]{9,8,7,6,5,4,3,2,1,0} };
    static readonly int[][] Pm = {
        new[]{0,1,2,3,4,5,6,7,8,9}, new[]{1,5,7,6,2,8,3,0,9,4}, new[]{5,8,0,3,7,9,6,1,4,2}, new[]{8,9,1,6,0,4,3,5,2,7},
        new[]{9,4,5,3,1,2,6,8,7,0}, new[]{4,2,8,6,5,7,3,9,0,1}, new[]{2,7,9,3,8,0,6,4,1,5}, new[]{7,0,4,6,9,1,3,2,5,8} };

    static bool Verhoeff(string num)
    {
        int c = 0;
        var digits = num.ToCharArray().Reverse().Select(ch => ch - '0').ToArray();
        for (int i = 0; i < digits.Length; i++) c = Dm[c][Pm[i % 8][digits[i]]];
        return c == 0;
    }

    static readonly HashSet<string> StateCodes = new(
        "AN AP AR AS BR CH CG DD DL DN GA GJ HP HR JH JK KA KL LA LD MH ML MN MP MZ NL OD OR PB PY RJ SK TN TR TS UK UA UP WB".Split(' '));

    public static readonly Dictionary<string, (string label, string hint)> IdTypes = new()
    {
        ["aadhaar"] = ("Aadhaar Card", "12 digits, e.g. 2345 6789 0123"),
        ["pan"] = ("PAN Card", "10 characters, e.g. ABCDE1234F"),
        ["dl"] = ("Driving Licence", "e.g. DL-0420110012345"),
        ["voter"] = ("Voter ID (EPIC)", "3 letters + 7 digits, e.g. ABC1234567"),
        ["passport"] = ("Passport", "1 letter + 7 digits, e.g. K1234567"),
    };

    public static string NormalizeId(string? value) => Regex.Replace((value ?? "").ToUpperInvariant(), @"[\s-]", "");

    public static (bool ok, string normalized, string? error) ValidateId(string type, string? value)
    {
        var v = NormalizeId(value);
        if (!IdTypes.ContainsKey(type)) return (false, v, "Select a valid ID type");
        if (v == "") return (false, v, "ID number is required");
        switch (type)
        {
            case "aadhaar":
                if (!Regex.IsMatch(v, @"^[2-9]\d{11}$")) return (false, v, "Aadhaar must be 12 digits and cannot start with 0 or 1");
                if (!Verhoeff(v)) return (false, v, "Aadhaar checksum failed – please re-check the number");
                break;
            case "pan":
                if (!Regex.IsMatch(v, @"^[A-Z]{3}[ABCFGHLJPTK][A-Z]\d{4}[A-Z]$")) return (false, v, "PAN must look like ABCDE1234F");
                break;
            case "dl":
            {
                var m = Regex.Match(v, @"^([A-Z]{2})(\d{2})(\d{4})(\d{7})$");
                if (!m.Success) return (false, v, "Driving Licence must be state code + 13 digits, e.g. DL0420110012345");
                if (!StateCodes.Contains(m.Groups[1].Value)) return (false, v, "Unknown state code in Driving Licence");
                int yr = int.Parse(m.Groups[3].Value);
                if (yr < 1950 || yr > DateTime.Now.Year) return (false, v, "Invalid issue year in Driving Licence");
                break;
            }
            case "voter":
                if (!Regex.IsMatch(v, @"^[A-Z]{3}\d{7}$")) return (false, v, "Voter ID must be 3 letters followed by 7 digits");
                break;
            case "passport":
                if (!Regex.IsMatch(v, @"^[A-PR-WY][1-9]\d\s?\d{4}[1-9]$")) return (false, v, "Passport must be 1 letter + 7 digits");
                break;
        }
        return (true, v, null);
    }

    public static string MaskId(string type, string? v)
    {
        if (string.IsNullOrEmpty(v)) return "";
        if (type == "aadhaar") return "XXXX XXXX " + v[^4..];
        return v[..2] + new string('*', Math.Max(0, v.Length - 6)) + v[^4..];
    }

    public static string NormPhone(string? p)
    {
        var digits = Regex.Replace(p ?? "", @"\D", "");
        digits = Regex.Replace(digits, @"^91(?=\d{10}$)", "");
        digits = Regex.Replace(digits, @"^0(?=\d{10}$)", "");
        return digits;
    }
    public static bool ValidPhone(string? p) => Regex.IsMatch(NormPhone(p), @"^[6-9]\d{9}$");
    public static bool ValidEmail(string? e) => Regex.IsMatch((e ?? "").Trim(), @"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$");
    public static string NormVehicle(string? v) => Regex.Replace((v ?? "").ToUpperInvariant(), @"[^A-Z0-9]", "");
}
