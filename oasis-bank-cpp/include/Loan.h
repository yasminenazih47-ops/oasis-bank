#pragma once
#include <string>

#include "Utils.h"

namespace oasis {

enum class LoanStatus { Pending, Approved, Rejected };

std::string loanStatusToString(LoanStatus s);
LoanStatus loanStatusFromString(const std::string& s);
std::string loanStatusLabel(LoanStatus s);

class Loan {
public:
    Loan(int id, int customerId, int accountId, Cents amount, int months, double annualRate,
         Cents monthlyPayment, std::string purpose, LoanStatus status, int decidedBy,
         std::string decisionNote, std::string createdAt, std::string decidedAt)
        : id_(id), customerId_(customerId), accountId_(accountId), amount_(amount), months_(months),
          annualRate_(annualRate), monthlyPayment_(monthlyPayment), purpose_(std::move(purpose)),
          status_(status), decidedBy_(decidedBy), decisionNote_(std::move(decisionNote)),
          createdAt_(std::move(createdAt)), decidedAt_(std::move(decidedAt)) {}

    
    static Cents monthlyPayment(Cents principal, int months, double annualRate);

    int id() const { return id_; }
    int customerId() const { return customerId_; }
    int accountId() const { return accountId_; }
    Cents amount() const { return amount_; }
    int months() const { return months_; }
    double annualRate() const { return annualRate_; }
    Cents monthlyPayment() const { return monthlyPayment_; }
    const std::string& purpose() const { return purpose_; }
    LoanStatus status() const { return status_; }
    int decidedBy() const { return decidedBy_; }
    const std::string& decisionNote() const { return decisionNote_; }
    const std::string& createdAt() const { return createdAt_; }
    const std::string& decidedAt() const { return decidedAt_; }

    void decide(LoanStatus s, int by, const std::string& note, const std::string& at) {
        status_ = s; decidedBy_ = by; decisionNote_ = note; decidedAt_ = at;
    }

private:
    int id_, customerId_, accountId_;
    Cents amount_;
    int months_;
    double annualRate_;
    Cents monthlyPayment_;
    std::string purpose_;
    LoanStatus status_;
    int decidedBy_;
    std::string decisionNote_, createdAt_, decidedAt_;
};

}  
