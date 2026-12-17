const { sql } = require('../config/db');

// 1. USER WISE MENU RIGHTS
const getUserRights = async (req, res) => {
    const { userId } = req.params;
    try {
        const result = await sql.query`
            SELECT 
                m.MenuID, 
                m.MenuName, 
                ISNULL(ur.IsVisible, 0) as IsVisible
            FROM tbl_MenuMaster m
            LEFT JOIN tbl_UserWsServicesRights ur ON m.MenuID = ur.MenuID AND ur.UserID = ${userId}
            ORDER BY m.MenuID ASC
        `;
        res.status(200).json(result.recordset);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching rights', error: error.message });
    }
};

const saveUserRights = async (req, res) => {
    const { userId, rights } = req.body; 
    try {
        await sql.query`DELETE FROM tbl_UserWsServicesRights WHERE UserID = ${userId}`;
        for (let right of rights) {
            await sql.query`
                INSERT INTO tbl_UserWsServicesRights (UserID, MenuID, IsVisible)
                VALUES (${userId}, ${right.MenuID}, ${right.IsVisible})
            `;
        }
        res.status(200).json({ message: 'Rights updated successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Error updating rights', error: error.message });
    }
};

// 2. USER LOGS
const getUserLogs = async (req, res) => {
    try {
        const result = await sql.query`
            SELECT 
                l.LogID, 
                u.Name as UserName, 
                l.LoginDate, 
                l.LoginTime, 
                l.LogoutDate, 
                l.LogoutTime
            FROM tbl_UserLog l
            JOIN tbl_UserMaster u ON l.UserID = u.UserID
            ORDER BY l.LogID DESC
        `;
        res.status(200).json(result.recordset);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching logs', error: error.message });
    }
};

// 3. DEALER MASTER
const getDealers = async (req, res) => {
    try {
        const result = await sql.query`
            SELECT 
                ISNULL(DealerID, 0) as DealerID, 
                ISNULL(DealerName, 'Unknown') as DealerName, 
                ISNULL(MobileNo, 'N/A') as MobileNo, 
                ISNULL(City, 'N/A') as City, 
                ISNULL(District, 'N/A') as District 
            FROM tbl_DealerMaster 
            ORDER BY DealerID DESC
        `;
        res.status(200).json(result.recordset);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching dealers', error: error.message });
    }
};

const saveDealer = async (req, res) => {
    const { id, dealerName, mobileNo, city, district } = req.body;
    try {
        if (id) {
            await sql.query`UPDATE tbl_DealerMaster SET DealerName=${dealerName}, MobileNo=${mobileNo}, City=${city}, District=${district} WHERE DealerID=${id}`;
        } else {
            await sql.query`INSERT INTO tbl_DealerMaster (DealerName, MobileNo, City, District) VALUES (${dealerName}, ${mobileNo}, ${city}, ${district})`;
        }
        res.status(200).json({ message: 'Dealer saved successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Error saving dealer', error: error.message });
    }
};

// 4. CUSTOMER WISE PRODUCT HISTORY
const getCustomerHistory = async (req, res) => {
    try {
        // 🚀 FIXED: Changed ProductCategory to Category (matches database schema)
        const result = await sql.query`
            SELECT 
                ISNULL(TicketNo, 'N/A') as TicketNo, 
                ISNULL(TicketDate, '') as TicketDate, 
                ISNULL(ClientName, 'Unknown') as ClientName, 
                ISNULL(Mobile, 'N/A') as MobileNo, 
                ISNULL(CallType, 'Repairs') as CallType, 
                ISNULL(TicketStatus, 'Pending') as TicketStatus, 
                ISNULL(Category, 'N/A') as ProductCategory, 
                ISNULL(ModelNo, 'N/A') as ModelNo, 
                ISNULL(SerialNo, 'N/A') as SerialNo, 
                ISNULL(DealerName, 'Direct') as DealerName
            FROM tbl_TicketMaster
            ORDER BY TicketID DESC
        `;
        res.status(200).json(result.recordset);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching customer history', error: error.message });
    }
};

// 5. REGISTERED PRODUCTS
const getRegisteredProducts = async (req, res) => {
    try {
        // 🚀 FIXED: Added LEFT JOIN to ProductMaster to actually fetch Size and Warranty!
        const result = await sql.query`
            SELECT 
                t.TicketID as RegID, 
                ISNULL(t.Mobile, 'N/A') as MobileNo, 
                ISNULL(t.DealerName, 'Direct') as DealerName, 
                ISNULL(t.ModelNo, 'N/A') as ModelNo, 
                ISNULL(t.Category, 'N/A') as ProductName, 
                ISNULL(p.Size, 'N/A') as ProductSize, 
                ISNULL(p.Warranty, 'N/A') as Warranty, 
                ISNULL(t.PurchaseDate, '') as PurchaseDate, 
                ISNULL(t.TicketDate, '') as RegisteredDate, 
                ISNULL(t.Remarks, '') as Remarks
            FROM tbl_TicketMaster t
            LEFT JOIN tbl_ProductMaster p ON t.ModelNo = p.ModelNo AND t.Category = p.ProductName
            WHERE t.CallType IN ('Installation', 'Warranty')
            ORDER BY t.TicketID DESC
        `;
        res.status(200).json(result.recordset);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching registered products', error: error.message });
    }
};

module.exports = { getUserRights, saveUserRights, getUserLogs, getDealers, saveDealer, getCustomerHistory, getRegisteredProducts };