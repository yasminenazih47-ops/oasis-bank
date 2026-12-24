#pragma once

#include <ctime>
#include <string>
#include <vector>

namespace oasis {

using Cents = long long;

namespace util {
std::string trim(const std::string& s);
std::string toLower(std::string s);
std::vector<std::string> split(const std::string& s, char sep);  
std::string join(const std::vector<std::string>& parts, char sep);
std::string escapeField(const std::string& s);                  
std::string unescapeField(const std::string& s);
std::string isoTime(std::time_t t);                             
std::string isoNow();
std::string dateOf(const std::string& iso);                     
std::string prettyTime(const std::string& iso);                  
}  

namespace validate {
std::string text(const std::string& value, const std::string& label,
                 bool required = true, std::size_t minLen = 0, std::size_t maxLen = 200);
Cents parseAmount(const std::string& value, const std::string& label = "Amount",
                  Cents maxEgp = 10'000'000);
int toInt(const std::string& value, const std::string& label);
std::string egp(Cents cents);   
std::string money(Cents cents);   
std::string username(const std::string& v);
std::string password(const std::string& v);
bool isEmail(const std::string& v);
bool isPhone(const std::string& v);
bool isNationalId(const std::string& v);
}  

} 