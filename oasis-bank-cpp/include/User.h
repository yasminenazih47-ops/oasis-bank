#pragma once

#include <memory>
#include <string>

namespace oasis {

enum class Role { Customer, Teller, Admin };

enum class Permission {
    ViewOwnAccounts, Transfer, RequestLoan,              
    ManageCustomers, CashOperations, ViewReports,            
    FreezeAccounts, DecideLoans, ManageEmployees,            
    ViewAudit, ResetCustomerAccess
};

std::string roleToString(Role r);         
Role roleFromString(const std::string& s);
std::string roleLabel(Role r);            


struct UserData {
    int id = 0;
    std::string username, passwordHash, fullName, nationalId, phone, email, address;
    bool active = true;
    std::string createdAt;
};

class User {
public:
    explicit User(UserData data) : d_(std::move(data)) {}
    virtual ~User() = default;                      

    virtual Role role() const = 0;                   
    virtual bool can(Permission p) const = 0;        
    bool isStaff() const { return role() != Role::Customer; }

    int id() const { return d_.id; }
    const std::string& username() const { return d_.username; }
    const std::string& passwordHash() const { return d_.passwordHash; }
    const std::string& fullName() const { return d_.fullName; }
    const std::string& nationalId() const { return d_.nationalId; }
    const std::string& phone() const { return d_.phone; }
    const std::string& email() const { return d_.email; }
    const std::string& address() const { return d_.address; }
    bool active() const { return d_.active; }
    const std::string& createdAt() const { return d_.createdAt; }

    void setPasswordHash(const std::string& h) { d_.passwordHash = h; }
    void setActive(bool a) { d_.active = a; }
    void setProfile(const std::string& name, const std::string& phone,
                    const std::string& email, const std::string& address) {
        d_.fullName = name; d_.phone = phone; d_.email = email; d_.address = address;
    }

protected:
    UserData d_;
};

class Customer : public User {
public:
    explicit Customer(UserData d) : User(std::move(d)) {}
    Role role() const override { return Role::Customer; }
    bool can(Permission p) const override;
};

class Teller : public User {
public:
    explicit Teller(UserData d) : User(std::move(d)) {}
    Role role() const override { return Role::Teller; }
    bool can(Permission p) const override;
};


class Admin : public Teller {
public:
    explicit Admin(UserData d) : Teller(std::move(d)) {}
    Role role() const override { return Role::Admin; }
    bool can(Permission p) const override;
};


std::unique_ptr<User> makeUser(Role role, UserData data);

}  
