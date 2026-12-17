const express = require('express');
const router = express.Router();

const {
    getTickets,
    getTicketFranchises,
    getTicketProducts,
    getTicketHistory,
    checkOpenPublicTicket,
    getPublicTicketStatus,
    saveTicket,
    deleteTicket,
    fetchSerialNumberProxy,
    fetchWarrantyByMobile,
} = require('../controllers/ticketController');

const { protect } = require('../middlewares/authMiddleware');

// Active franchise options for ticket filters.
router.get('/franchises', protect, getTicketFranchises);

// Dynamic product options from tbl_ProductMaster.
router.get('/products', protect, getTicketProducts);

// Public duplicate validation used by Raise Complaint and Book Installation.
// IMPORTANT: keep this route before '/:id/history'.
router.get('/check-open', checkOpenPublicTicket);

// Public Status Check screen.
// Reads a limited safe field set directly from tbl_TicketMaster and includes
// the assigned franchise details. Keep before '/:id/history'.
router.get('/status-check', getPublicTicketStatus);

// Complete status timeline for a ticket.
router.get('/:id/history', protect, getTicketHistory);

// Protected ticket list.
router.get('/', protect, getTickets);

// Existing public ticket creation flow preserved.
router.post('/', saveTicket);

// Existing delete API preserved for compatibility, but the Franchise Wise
// Ticket screen no longer exposes a Delete Ticket button.
router.delete('/:id', protect, deleteTicket);

// Existing utility/public routes preserved.
router.post('/fetch-serial', fetchSerialNumberProxy);
router.get('/mobile/:mobileNo', fetchWarrantyByMobile);

module.exports = router;
