package ro.anm.medicamente.notificari_livrari_intracomunitare;

/**
 * One row of the PDF table. Column headers: Denumire comerciala (conform APP), DCI, Forma farmaceutica,
 * Marime de ambalaj, Lot, Cantitate notificata, Data notificarii.
 */
public record DeliveryNotification(
        String name,
        String dci,
        String pharmaceuticalForm,
        String packageSize,
        String lot,
        String notifiedQuantity,
        String notificationDate) {
}
