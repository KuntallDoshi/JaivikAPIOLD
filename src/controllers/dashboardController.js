const { sql } = require('../config/db');
const apiCache = require('../utils/cache');

const getDashboardSummary = async (req, res) => {
    const { startDate, endDate } = req.query;
    
    // Dynamic cache key so filters don't override the default view
    const cacheKey = (startDate && endDate)
            ? `dashboard_close_v2_${startDate}_${endDate}`
            : 'dashboard_close_v2_default';

    try {
        if (apiCache.has(cacheKey)) {
            return res.status(200).json(apiCache.get(cacheKey));
        }

        const request = new sql.Request();
        let dateFilter = '';
        let chartDateFilter = 'CreatedDate >= CAST(GETDATE() - 7 AS DATE)';

        // 🚀 Apply Date Filter if provided from Flutter App
        if (startDate && endDate) {
            request.input('startDate', sql.Date, startDate);
            request.input('endDate', sql.Date, endDate);
            dateFilter = 'WHERE CAST(CreatedDate AS DATE) >= @startDate AND CAST(CreatedDate AS DATE) <= @endDate';
            chartDateFilter = 'CAST(CreatedDate AS DATE) >= @startDate AND CAST(CreatedDate AS DATE) <= @endDate';
        }

        // 🚀 PERFECT BIFURCATION QUERY
        const summaryQuery = request.query(`
            SELECT 
                COUNT(*) as totalTickets,
                SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(CallType, '')))) = 'repairs' THEN 1 ELSE 0 END) as totalComplaints,
                SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(CallType, '')))) = 'installation' THEN 1 ELSE 0 END) as totalInstallations,
                
                -- Pending Splits
                SUM(CASE WHEN CallType = 'Repairs' AND TicketStatus IN ('Generated', 'Advance Replacement', 'report pending', 'Required Product CallBack', 'Inward at HO', 'OUtward from HO', 'Part required', 'Customer verfication', 'Customer verification', 'Customer verifciation') THEN 1 ELSE 0 END) as pendingComplaints,
                SUM(CASE WHEN CallType = 'Installation' AND TicketStatus IN ('Generated', 'Call report', 'Customer verifciation', 'Customer verification', 'Customer verfication') THEN 1 ELSE 0 END) as pendingInstallations,

                -- Allocated Splits
                SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(CallType, '')))) = 'repairs' AND LOWER(LTRIM(RTRIM(ISNULL(TicketStatus, '')))) = 'allocated' THEN 1 ELSE 0 END) as allocatedComplaints,
                SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(CallType, '')))) = 'installation' AND LOWER(LTRIM(RTRIM(ISNULL(TicketStatus, '')))) = 'allocated' THEN 1 ELSE 0 END) as allocatedInstallations,

                -- Closed Splits - exact final status only
                SUM(
                    CASE
                        WHEN LOWER(LTRIM(RTRIM(ISNULL(CallType, '')))) = 'repairs'
                         AND LOWER(LTRIM(RTRIM(ISNULL(TicketStatus, '')))) = 'ticket close'
                        THEN 1
                        ELSE 0
                    END
                ) AS closedComplaints,

                SUM(
                    CASE
                        WHEN LOWER(LTRIM(RTRIM(ISNULL(CallType, '')))) = 'installation'
                         AND LOWER(LTRIM(RTRIM(ISNULL(TicketStatus, '')))) = 'call close'
                        THEN 1
                        ELSE 0
                    END
                ) AS closedInstallations
            FROM tbl_TicketMaster
            ${dateFilter}
        `);

        // 🚀 CHART QUERY (Splits complaints and installs per day!)
        const chartQuery = request.query(`
            SELECT 
                CAST(CreatedDate AS DATE) as date, 
                SUM(CASE WHEN CallType = 'Repairs' THEN 1 ELSE 0 END) as complaintCount,
                SUM(CASE WHEN CallType = 'Installation' THEN 1 ELSE 0 END) as installCount
            FROM tbl_TicketMaster
            WHERE ${chartDateFilter}
            GROUP BY CAST(CreatedDate AS DATE)
            ORDER BY date ASC
        `);

        const [summaryResult, chartResult] = await Promise.all([summaryQuery, chartQuery]);
        const summary = summaryResult.recordset[0];

        const responseData = {
            totalTickets: summary.totalTickets || 0,
            totalComplaints: summary.totalComplaints || 0,
            totalInstallations: summary.totalInstallations || 0,
            pendingComplaints: summary.pendingComplaints || 0,
            pendingInstallations: summary.pendingInstallations || 0,
            allocatedComplaints: summary.allocatedComplaints || 0,
            allocatedInstallations: summary.allocatedInstallations || 0,
            closedComplaints: summary.closedComplaints || 0,
            closedInstallations: summary.closedInstallations || 0,
            chartData: chartResult.recordset 
        };

        apiCache.set(cacheKey, responseData, 60);
        res.status(200).json(responseData);

    } catch (error) {
        console.error('Error fetching dashboard summary:', error);
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

module.exports = { getDashboardSummary };