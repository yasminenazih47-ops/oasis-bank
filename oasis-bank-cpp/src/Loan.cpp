#include "Loan.h"

#include <cmath>

#include "Errors.h"

namespace oasis {

std::string loanStatusToString(LoanStatus s) {
    switch (s) {
        case LoanStatus::Pending: return "pending";
        case LoanStatus::Approved: return "approved";
        default: return "rejected";
    }
}

LoanStatus loanStatusFromString(const std::string& s) {
    if (s == "pending") return LoanStatus::Pending;
    if (s == "approved") return LoanStatus::Approved;
    if (s == "rejected") return LoanStatus::Rejected;
    throw ValidationError("Invalid loan status");
}

std::string loanStatusLabel(LoanStatus s) {
    switch (s) {
        case LoanStatus::Pending: return "Pending";
        case LoanStatus::Approved: return "Approved";
        default: return "Rejected";
    }
}

Cents Loan::monthlyPayment(Cents principal, int months, double annualRate) {
    double r = annualRate / 12.0;
    if (r == 0.0) return static_cast<Cents>(std::llround(static_cast<double>(principal) / months));
    return static_cast<Cents>(std::llround(principal * r / (1.0 - std::pow(1.0 + r, -months))));
}

}  
