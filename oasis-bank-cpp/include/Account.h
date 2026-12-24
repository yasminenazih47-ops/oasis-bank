#pragma once

#include <memory>
#include <string>

#include "Utils.h"

namespace oasis {

enum class AccountType { Savings, Current };
enum class AccountStatus { Active, Frozen, Closed };

std::string accountTypeToString(AccountType t);
AccountType accountTypeFromString(const std::string& s);
std::string accountStatusToString(AccountStatus s);
AccountStatus accountStatusFromString(const std::string& s);

class Account {
public:
    Account(int id, std::string number, int customerId, Cents balance,
            AccountStatus status, std::string createdAt)
        : id_(id), number_(std::move(number)), customerId_(customerId), balance_(balance),
          status_(status), createdAt_(std::move(createdAt)) {}
    virtual ~Account() = default;

    virtual AccountType type() const = 0;
    virtual std::string typeName() const = 0;
    virtual Cents minBalance() const { return 0; }

    void credit(Cents amount);   
    void debit(Cents amount);    

    int id() const { return id_; }
    const std::string& number() const { return number_; }
    int customerId() const { return customerId_; }
    Cents balance() const { return balance_; }
    AccountStatus status() const { return status_; }
    const std::string& createdAt() const { return createdAt_; }
    bool isActive() const { return status_ == AccountStatus::Active; }

    void setStatus(AccountStatus s) { status_ = s; }
    void setBalance(Cents b) { balance_ = b; }  

protected:
    int id_;
    std::string number_;
    int customerId_;
    Cents balance_;
    AccountStatus status_;
    std::string createdAt_;
};

class SavingsAccount : public Account {
public:
    using Account::Account;
    AccountType type() const override { return AccountType::Savings; }
    std::string typeName() const override { return "Savings"; }
};

class CurrentAccount : public Account {
public:
    using Account::Account;
    AccountType type() const override { return AccountType::Current; }
    std::string typeName() const override { return "Current"; }
};

std::unique_ptr<Account> makeAccount(AccountType type, int id, std::string number, int customerId,
                                     Cents balance, AccountStatus status, std::string createdAt);

} 
