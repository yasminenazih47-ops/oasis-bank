#pragma once

#include <string>

namespace oasis {

struct ContactMessage {
    int id = 0;
    std::string name, email, phone, subject, message;
    bool isRead = false;
    std::string createdAt;
};

struct Branch {
    int id = 0;
    std::string name, city, address, phone, hours;
};

struct AuditEntry {
    int id = 0;
    int userId = 0;          
    std::string username, action, details, createdAt;
};

}  
