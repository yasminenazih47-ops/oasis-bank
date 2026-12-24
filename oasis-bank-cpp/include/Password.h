#pragma once

#include <string>

namespace oasis {

class PasswordHasher {
public:
    static std::string hash(const std::string& password);                         
    static bool verify(const std::string& password, const std::string& stored);   
    static std::string sha256Hex(const std::string& data);                        
};

} 
