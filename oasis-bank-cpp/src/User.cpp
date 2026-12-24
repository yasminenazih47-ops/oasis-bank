#include "User.h"

#include "Errors.h"

namespace oasis {

std::string roleToString(Role r) {
    switch (r) {
        case Role::Admin: return "admin";
        case Role::Teller: return "teller";
        default: return "customer";
    }
}

Role roleFromString(const std::string& s) {
    if (s == "admin") return Role::Admin;
    if (s == "teller") return Role::Teller;
    if (s == "customer") return Role::Customer;
    throw ValidationError("Unknown role: " + s);
}

std::string roleLabel(Role r) {
    switch (r) {
        case Role::Admin: return "Admin";
        case Role::Teller: return "Teller";
        default: return "Customer";
    }
}


bool Customer::can(Permission p) const {
    return p == Permission::ViewOwnAccounts || p == Permission::Transfer || p == Permission::RequestLoan;
}

bool Teller::can(Permission p) const {
    return p == Permission::ManageCustomers || p == Permission::CashOperations || p == Permission::ViewReports;
}

bool Admin::can(Permission p) const {
    switch (p) {
        case Permission::FreezeAccounts:
        case Permission::DecideLoans:
        case Permission::ManageEmployees:
        case Permission::ViewAudit:
        case Permission::ResetCustomerAccess:
            return true;
        default:
            return Teller::can(p);     
    }
}

std::unique_ptr<User> makeUser(Role role, UserData data) {
    switch (role) {
        case Role::Admin: return std::make_unique<Admin>(std::move(data));
        case Role::Teller: return std::make_unique<Teller>(std::move(data));
        default: return std::make_unique<Customer>(std::move(data));
    }
}

} 