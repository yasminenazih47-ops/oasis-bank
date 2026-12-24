#pragma once
#include <string>

#include "Utils.h"

namespace oasis {

enum class TxType { Deposit, Withdraw, TransferIn, TransferOut };

inline std::string txTypeToString(TxType t) {
    switch (t) {
        case TxType::Deposit: return "deposit";
        case TxType::Withdraw: return "withdraw";
        case TxType::TransferIn: return "transfer_in";
        default: return "transfer_out";
    }
}
inline TxType txTypeFromString(const std::string& s) {
    if (s == "deposit") return TxType::Deposit;
    if (s == "withdraw") return TxType::Withdraw;
    if (s == "transfer_in") return TxType::TransferIn;
    return TxType::TransferOut;
}
inline std::string txTypeLabel(TxType t) {
    switch (t) {
        case TxType::Deposit: return "Deposit";
        case TxType::Withdraw: return "Withdrawal";
        case TxType::TransferIn: return "Transfer in";
        default: return "Transfer out";
    }
}

class Transaction {
public:
    Transaction(int id, int accountId, TxType type, Cents amount, Cents balanceAfter,
                std::string counterparty, std::string description, int createdBy, std::string createdAt)
        : id_(id), accountId_(accountId), type_(type), amount_(amount), balanceAfter_(balanceAfter),
          counterparty_(std::move(counterparty)), description_(std::move(description)),
          createdBy_(createdBy), createdAt_(std::move(createdAt)) {}

    int id() const { return id_; }
    int accountId() const { return accountId_; }
    TxType type() const { return type_; }
    Cents amount() const { return amount_; }
    Cents balanceAfter() const { return balanceAfter_; }
    const std::string& counterparty() const { return counterparty_; }
    const std::string& description() const { return description_; }
    int createdBy() const { return createdBy_; }
    const std::string& createdAt() const { return createdAt_; }
    bool isIncoming() const { return type_ == TxType::Deposit || type_ == TxType::TransferIn; }

private:
    int id_, accountId_;
    TxType type_;
    Cents amount_, balanceAfter_;
    std::string counterparty_, description_;
    int createdBy_;
    std::string createdAt_;
};

} 
