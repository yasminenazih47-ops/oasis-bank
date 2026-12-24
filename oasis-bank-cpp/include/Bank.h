#pragma once
#include <ctime>
#include <map>
#include <memory>
#include <optional>
#include <random>
#include <string>
#include <utility>
#include <vector>

#include "Account.h"
#include "Errors.h"
#include "Loan.h"
#include "Records.h"
#include "Transaction.h"
#include "User.h"
#include "Utils.h"

namespace oasis {

struct BankConfig {
    std::string bankName = "Oasis Educational Bank";
    double loanAnnualRate = 0.14;
    Cents transferLimit = 100'000;        
    Cents dailyTransferLimit = 200'000;   
    Cents cashLimit = 500'000;            
    Cents loanMin = 5'000, loanMax = 1'000'000;
    int monthsMin = 6, monthsMax = 84;
    int maxLoginFails = 5;
    int loginWindowSec = 5 * 60;
    int sessionTtlSec = 30 * 60;
};

enum class Portal { Staff, Customer };

class Session {
public:
    Session(User* user, int ttlSec, std::time_t now = std::time(nullptr))
        : user_(user), ttl_(ttlSec), last_(now) {}
    const User& user() const { return *user_; }
    void touch(std::time_t now = std::time(nullptr));   
private:
    User* user_;
    int ttl_;
    std::time_t last_;
};

struct Receipt {
    int reference = 0;
    std::string fromAccount, toAccount, toName, description, createdAt;
    Cents amount = 0, balance = 0;
};

struct DailyVolume { std::string date; Cents volume = 0; };

struct BankStats {
    int customers = 0, accounts = 0, pendingLoans = 0, unreadMessages = 0, todayCount = 0;
    Cents totalDeposits = 0, todayVolume = 0;
    std::vector<DailyVolume> daily;
};

struct NewUserData {
    std::string username, password, fullName, nationalId, phone, email, address;
};

struct CustomerUpdate {
    std::string fullName, phone, email, address;
    std::optional<bool> active;                
    std::optional<std::string> newPassword;     
};

struct CustomerRow { const User* user; int accountsCount; Cents totalBalance; };
struct AccountRow { const Account* account; std::string customerName; };
struct TxRow { const Transaction* tx; std::string accountNumber, customerName; };

class Bank {
public:
    explicit Bank(std::string dataFile, BankConfig config = BankConfig());

    void load();        
    void save() const;    

    const BankConfig& config() const { return cfg_; }

    Session login(const std::string& username, const std::string& password, Portal portal);
    void logout(const User& actor);
    void changePassword(const User& actor, const std::string& current, const std::string& next);

 
    const std::vector<Branch>& branches() const { return branches_; }
    void submitContact(const std::string& name, const std::string& email, const std::string& phone,
                       const std::string& subject, const std::string& message);

    std::vector<const Account*> myAccounts(const User& actor) const;
    std::pair<const Account*, std::vector<const Transaction*>> statement(const User& actor, int accountId) const;
    std::string beneficiaryName(const User& actor, const std::string& accountNumber) const;
    Receipt transfer(const User& actor, int fromAccountId, const std::string& toAccountNumber,
                     const std::string& amount, const std::string& description);
    std::vector<const Loan*> myLoans(const User& actor) const;
    Cents requestLoan(const User& actor, int accountId, const std::string& amount, int months,
                      const std::string& purpose);   // يرجّع القسط الشهري

 
    BankStats stats(const User& actor) const;
    std::vector<CustomerRow> customers(const User& actor, const std::string& query = "") const;
    const User& customer(const User& actor, int customerId) const;
    std::vector<const Account*> accountsOfCustomer(const User& actor, int customerId) const;
    std::vector<AccountRow> accounts(const User& actor, const std::string& query = "") const;
    std::vector<TxRow> transactions(const User& actor, const std::string& accountNumber = "", int limit = 200) const;
    std::vector<const Loan*> loans(const User& actor, const std::string& status = "") const;
    std::vector<const ContactMessage*> messages(const User& actor) const;
    std::vector<const User*> employees(const User& actor) const;
    std::vector<const AuditEntry*> auditLog(const User& actor, int limit = 200) const;
    std::string customerName(int customerId) const;
    std::string accountNumberOf(int accountId) const;


    int createCustomer(const User& actor, const NewUserData& data);
    void updateCustomer(const User& actor, int customerId, const CustomerUpdate& update);
    std::string openAccount(const User& actor, int customerId, AccountType type, const std::string& initialDeposit);
    Cents cashOperation(const User& actor, int accountId, TxType kind, const std::string& amount,
                        const std::string& description);   // Deposit أو Withdraw
    void setAccountStatus(const User& actor, int accountId, AccountStatus status);
    void decideLoan(const User& actor, int loanId, bool approve, const std::string& note);
    void markMessageRead(const User& actor, int messageId);
    int createEmployee(const User& actor, Role role, const NewUserData& data);
    void setEmployeeActive(const User& actor, int employeeId, bool active);
    void resetEmployeePassword(const User& actor, int employeeId, const std::string& newPassword);

private:
    
    User* findUser(int id) const;
    User* findUsername(const std::string& username) const;
    Account* findAccount(int id) const;
    Account* findAccountNumber(const std::string& number) const;
    User& require(const User& actor, Permission p) const;          

    
    std::pair<Cents, int> applyTx(Account& acc, TxType type, Cents amount, const std::string& description,
                                  const std::string& counterparty, int createdBy, const std::string& at = "");
    void audit(const User* actor, const std::string& action, const std::string& details);
    std::string newAccountNumber();
    UserData validateNewUser(Role role, const NewUserData& d) const;
    int insertUser(Role role, UserData data);
    Account& insertAccount(int customerId, AccountType type, Cents balance = 0, const std::string& at = "");
    int nextTxId() const;
    void seed();

    std::string file_;
    BankConfig cfg_;
    std::vector<std::unique_ptr<User>> users_;
    std::vector<std::unique_ptr<Account>> accounts_;
    std::vector<Transaction> txs_;
    std::vector<Loan> loans_;
    std::vector<ContactMessage> messages_;
    std::vector<Branch> branches_;
    std::vector<AuditEntry> audit_;

    std::map<std::string, std::vector<std::time_t>> loginFails_;
    std::vector<std::time_t> contactHits_;
    std::string dummyHash_;
    std::mt19937_64 rng_;
};

}  
