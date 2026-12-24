#pragma once

#include <stdexcept>
#include <string>

namespace oasis {

class BankError : public std::runtime_error {
public:
    explicit BankError(const std::string& message) : std::runtime_error(message) {}
};

class ValidationError : public BankError {
public:
    explicit ValidationError(const std::string& m) : BankError(m) {}
};

class AuthError : public BankError {
public:
    explicit AuthError(const std::string& m) : BankError(m) {}
};

class PermissionError : public BankError {
public:
    explicit PermissionError(const std::string& m = "You do not have permission for this action")
        : BankError(m) {}
};

class NotFoundError : public BankError {
public:
    explicit NotFoundError(const std::string& m) : BankError(m) {}
};

class InsufficientFundsError : public BankError {
public:
    InsufficientFundsError() : BankError("Insufficient funds") {}
};

}  
