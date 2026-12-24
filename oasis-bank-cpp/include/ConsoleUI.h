#pragma once

#include <functional>
#include <iostream>
#include <string>
#include <vector>

#include "Bank.h"

namespace oasis {

class ConsoleIO {
public:
    ConsoleIO(std::istream& in, std::ostream& out) : in_(in), out_(out) {}

    std::string ask(const std::string& label);          
    bool confirm(const std::string& question);           
    void println(const std::string& s = "");
    void heading(const std::string& title);
    void table(const std::vector<std::string>& headers, const std::vector<std::vector<std::string>>& rows,
               const std::string& emptyMsg = "No data");
    bool eof() const { return eof_; }

private:
    std::istream& in_;
    std::ostream& out_;
    bool eof_ = false;
};

class Menu {
public:
    Menu(Bank& bank, ConsoleIO& io) : bank_(bank), io_(io) {}
    virtual ~Menu() = default;
    virtual void run() = 0;

protected:
    struct Item {
        std::string label;
        std::function<void()> action;
    };
    void loop(const std::string& title, const std::vector<Item>& items, const std::string& zeroLabel = "Back");
    virtual void beforeAction() {}                  
    virtual bool finished() const { return false; }

    Bank& bank_;
    ConsoleIO& io_;
};

class PublicMenu : public Menu {
public:
    using Menu::Menu;
    void run() override;
};

class AuthenticatedMenu : public Menu {
public:
    AuthenticatedMenu(Bank& bank, ConsoleIO& io, Session session)
        : Menu(bank, io), session_(std::move(session)) {}

protected:
    void beforeAction() override;                        
    bool finished() const override { return ended_; }
    const User& user() const { return session_.user(); }
    bool can(Permission p) const { return user().can(p); }
    void changePassword();
    void finish();                                       

    Session session_;
    bool ended_ = false;
};

class CustomerMenu : public AuthenticatedMenu {
public:
    using AuthenticatedMenu::AuthenticatedMenu;
    void run() override;

private:
    void showAccounts();
    void showStatement();
    void doTransfer();
    void showLoans();
    void applyLoan();
};

class StaffMenu : public AuthenticatedMenu {
public:
    using AuthenticatedMenu::AuthenticatedMenu;
    void run() override;

private:
    void dashboard();
    void listCustomers();
    void newCustomer();
    void customerDetails();
    void editCustomer();
    void openAccount();
    void cash(TxType kind);
    void listAccounts();
    void listTransactions();
    void listLoans();
    void decideLoan();
    void messages();
    void accountStatus();
    void employees();
    void auditLog();
};

class MainMenu : public Menu {
public:
    using Menu::Menu;
    void run() override;

private:
    void customerLogin();
    void staffLogin();
};

}
