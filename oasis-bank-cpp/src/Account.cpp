#include "Account.h"

#include "Errors.h"

namespace oasis {

std::string accountTypeToString(AccountType t) { return t == AccountType::Savings ? "savings" : "current"; }

AccountType accountTypeFromString(const std::string& s) {
    if (s == "savings") return AccountType::Savings;
    if (s == "current") return AccountType::Current;
    throw ValidationError("Invalid account type");
}

std::string accountStatusToString(AccountStatus s) {
    switch (s) {
        case AccountStatus::Active: return "active";
        case AccountStatus::Frozen: return "frozen";
        default: return "closed";
    }
}

AccountStatus accountStatusFromString(const std::string& s) {
    if (s == "active") return AccountStatus::Active;
    if (s == "frozen") return AccountStatus::Frozen;
    if (s == "closed") return AccountStatus::Closed;
    throw ValidationError("Invalid status");
}

void Account::credit(Cents amount) { balance_ += amount; }

void Account::debit(Cents amount) {
    if (balance_ - amount < minBalance()) throw InsufficientFundsError();   
    balance_ -= amount;
}

std::unique_ptr<Account> makeAccount(AccountType type, int id, std::string number, int customerId,
                                     Cents balance, AccountStatus status, std::string createdAt) {
    if (type == AccountType::Savings)
        return std::make_unique<SavingsAccount>(id, std::move(number), customerId, balance, status, std::move(createdAt));
    return std::make_unique<CurrentAccount>(id, std::move(number), customerId, balance, status, std::move(createdAt));
}

}  
