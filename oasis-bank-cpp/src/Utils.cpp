#include "Utils.h"

#include <algorithm>
#include <cctype>
#include <regex>

#include "Errors.h"

namespace oasis {


namespace util {

std::string trim(const std::string& s) {
    std::size_t b = 0, e = s.size();
    while (b < e && std::isspace(static_cast<unsigned char>(s[b]))) ++b;
    while (e > b && std::isspace(static_cast<unsigned char>(s[e - 1]))) --e;
    return s.substr(b, e - b);
}

std::string toLower(std::string s) {
    for (char& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return s;
}

std::vector<std::string> split(const std::string& s, char sep) {
    std::vector<std::string> out;
    std::string cur;
    for (char c : s) {
        if (c == sep) { out.push_back(cur); cur.clear(); }
        else cur += c;
    }
    out.push_back(cur);
    return out;
}

std::string join(const std::vector<std::string>& parts, char sep) {
    std::string out;
    for (std::size_t i = 0; i < parts.size(); ++i) {
        if (i) out += sep;
        out += parts[i];
    }
    return out;
}

std::string escapeField(const std::string& s) {
    std::string out;
    for (char c : s) {
        switch (c) {
            case '\\': out += "\\\\"; break;
            case '\t': out += "\\t"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            default: out += c;
        }
    }
    return out;
}

std::string unescapeField(const std::string& s) {
    std::string out;
    for (std::size_t i = 0; i < s.size(); ++i) {
        if (s[i] == '\\' && i + 1 < s.size()) {
            ++i;
            switch (s[i]) {
                case 't': out += '\t'; break;
                case 'n': out += '\n'; break;
                case 'r': out += '\r'; break;
                default: out += s[i];
            }
        } else out += s[i];
    }
    return out;
}

std::string isoTime(std::time_t t) {
    std::tm tmv{};
#ifdef _WIN32
    gmtime_s(&tmv, &t);
#else
    gmtime_r(&t, &tmv);
#endif
    char buf[32];
    std::strftime(buf, sizeof buf, "%Y-%m-%dT%H:%M:%SZ", &tmv);
    return buf;
}

std::string isoNow() { return isoTime(std::time(nullptr)); }

std::string dateOf(const std::string& iso) { return iso.substr(0, 10); }

std::string prettyTime(const std::string& iso) {
    if (iso.size() < 16) return iso;
    return iso.substr(0, 10) + " " + iso.substr(11, 5);
}

}  
namespace validate {

static std::size_t utf8Length(const std::string& s) {
    std::size_t n = 0;
    for (unsigned char c : s) if ((c & 0xC0) != 0x80) ++n;   
    return n;
}

std::string text(const std::string& value, const std::string& label, bool required,
                 std::size_t minLen, std::size_t maxLen) {
    std::string t = util::trim(value);
    if (t.empty()) {
        if (required) throw ValidationError("Field is required: " + label);
        return "";
    }
    std::size_t n = utf8Length(t);
    if (n < minLen) throw ValidationError(label + " is too short");
    if (n > maxLen) throw ValidationError(label + " is too long");
    return t;
}

Cents parseAmount(const std::string& value, const std::string& label, Cents maxEgp) {
    static const std::regex re(R"(^(-?)(\d{1,15})(?:\.(\d+))?$)");
    std::string s = util::trim(value);
    std::smatch m;
    if (!std::regex_match(s, m, re)) throw ValidationError(label + " is invalid");
    bool negative = m[1].length() > 0;
    std::string whole = m[2].str();
    std::string frac = m[3].matched ? m[3].str() : "";
    while (!frac.empty() && frac.back() == '0') frac.pop_back();
    if (frac.size() > 2) throw ValidationError(label + " accepts at most two decimal places");
    Cents cents = std::stoll(whole) * 100 + std::stoll((frac + "00").substr(0, 2));
    if (negative || cents == 0) throw ValidationError(label + " must be greater than zero");
    if (cents > maxEgp * 100) throw ValidationError(label + " exceeds the allowed limit");
    return cents;
}

int toInt(const std::string& value, const std::string& label) {
    static const std::regex re(R"(^\s*-?\d{1,9}\s*$)");
    if (!std::regex_match(value, re)) throw ValidationError(label + " is invalid");
    return std::stoi(value);
}

std::string egp(Cents cents) {
    std::string sign = cents < 0 ? "-" : "";
    Cents a = cents < 0 ? -cents : cents;
    std::string frac = std::to_string(a % 100);
    if (frac.size() < 2) frac = "0" + frac;
    return sign + std::to_string(a / 100) + "." + frac;
}

std::string money(Cents cents) {
    std::string sign = cents < 0 ? "-" : "";
    Cents a = cents < 0 ? -cents : cents;
    std::string whole = std::to_string(a / 100), grouped;
    int count = 0;
    for (auto it = whole.rbegin(); it != whole.rend(); ++it) {
        if (count && count % 3 == 0) grouped += ',';
        grouped += *it;
        ++count;
    }
    std::reverse(grouped.begin(), grouped.end());
    std::string frac = std::to_string(a % 100);
    if (frac.size() < 2) frac = "0" + frac;
    return sign + grouped + "." + frac;
}

std::string username(const std::string& v) {
    static const std::regex re(R"(^[A-Za-z0-9_.-]{3,30}$)");
    std::string t = util::trim(v);
    if (!std::regex_match(t, re))
        throw ValidationError("Username: 3-30 English letters or digits (_ . - allowed)");
    return t;
}

std::string password(const std::string& v) {
    if (v.size() < 8 || v.size() > 128) throw ValidationError("Password must be at least 8 characters");
    bool letter = false, digit = false;
    for (unsigned char c : v) { if (std::isalpha(c)) letter = true; if (std::isdigit(c)) digit = true; }
    if (!(letter && digit)) throw ValidationError("Password must contain letters and digits");
    return v;
}

bool isEmail(const std::string& v) {
    static const std::regex re(R"(^[^@\s]+@[^@\s]+\.[^@\s]+$)");
    return std::regex_match(v, re);
}
bool isPhone(const std::string& v) {
    static const std::regex re(R"(^\+?\d{8,15}$)");
    return std::regex_match(v, re);
}
bool isNationalId(const std::string& v) {
    static const std::regex re(R"(^\d{14}$)");
    return std::regex_match(v, re);
}

}  
} 
