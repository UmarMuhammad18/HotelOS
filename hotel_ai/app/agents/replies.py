"""What we say to guests.

Replies are fixed sentences, never model output, so a guest cannot steer them
and they are the same with or without a model. Six languages are built in. For
any other language the model translates the sentence if there is time, and the
guest gets English if not.
"""

from __future__ import annotations

import re

from app.llm.client import LLMClient
from app.llm.deadline import Deadline, call_within
from app.models import GuestReply
from app.utils.logging import get_logger

log = get_logger(__name__)

REPLIES: dict[str, dict[str, str]] = {
    "team": {
        "en": "Thank you. Your request is with our team and they'll be in touch shortly.",
        "es": "Gracias. Nuestro equipo ya tiene su solicitud y se pondrá en contacto en breve.",
        "fr": "Merci. Votre demande est entre les mains de notre équipe, qui vous recontactera sous peu.",
        "de": "Vielen Dank. Ihre Anfrage liegt unserem Team vor. Wir melden uns in Kürze bei Ihnen.",
        "it": "Grazie. Il nostro team ha ricevuto la sua richiesta e la contatterà a breve.",
        "pt": "Obrigado. A nossa equipa já tem o seu pedido e entrará em contacto em breve.",
    },
    "housekeeping": {
        "en": "Thank you. Housekeeping has your request for room {room}.",
        "es": "Gracias. El servicio de limpieza ya tiene su solicitud para la habitación {room}.",
        "fr": "Merci. Le service d'étage a bien reçu votre demande pour la chambre {room}.",
        "de": "Vielen Dank. Das Housekeeping hat Ihre Anfrage für Zimmer {room} erhalten.",
        "it": "Grazie. Il servizio ai piani ha ricevuto la sua richiesta per la camera {room}.",
        "pt": "Obrigado. O serviço de limpeza já tem o seu pedido para o quarto {room}.",
    },
    "maintenance": {
        "en": "We're sorry about this. Maintenance has been asked to come to room {room}.",
        "es": "Lamentamos lo ocurrido. Hemos pedido a mantenimiento que acuda a la habitación {room}.",
        "fr": "Nous sommes désolés. Nous avons demandé à la maintenance de passer à la chambre {room}.",
        "de": "Das tut uns leid. Wir haben die Haustechnik gebeten, zu Zimmer {room} zu kommen.",
        "it": "Ci dispiace. Abbiamo chiesto alla manutenzione di venire alla camera {room}.",
        "pt": "Lamentamos o sucedido. Pedimos à manutenção que vá ao quarto {room}.",
    },
    "food": {
        "en": "Thank you. Room service has your request for room {room} and will confirm it with you.",
        "es": "Gracias. El servicio de habitaciones ya tiene su solicitud para la habitación {room} y se la confirmará.",
        "fr": "Merci. Le service en chambre a reçu votre demande pour la chambre {room} et vous la confirmera.",
        "de": "Vielen Dank. Der Zimmerservice hat Ihre Anfrage für Zimmer {room} erhalten und bestätigt sie Ihnen.",
        "it": "Grazie. Il servizio in camera ha ricevuto la sua richiesta per la camera {room} e gliela confermerà.",
        "pt": "Obrigado. O serviço de quartos já tem o seu pedido para o quarto {room} e irá confirmá-lo.",
    },
    "security": {
        "en": "Thank you for telling us. We've asked our security team to look into this now.",
        "es": "Gracias por avisarnos. Hemos pedido a nuestro equipo de seguridad que lo atienda ahora.",
        "fr": "Merci de nous avoir prévenus. Nous avons demandé à notre équipe de sécurité d'intervenir.",
        "de": "Danke für den Hinweis. Wir haben unser Sicherheitsteam gebeten, sich jetzt darum zu kümmern.",
        "it": "Grazie per averci avvisato. Abbiamo chiesto alla sicurezza di occuparsene subito.",
        "pt": "Obrigado por nos avisar. Pedimos à nossa equipa de segurança que trate disto agora.",
    },
    "deferred": {
        "en": "Thank you. We have your request for room {room}. It's quiet hours now, so please tell us if you need it tonight.",
        "es": "Gracias. Tenemos su solicitud para la habitación {room}. Ahora es horario de descanso; díganos si lo necesita esta noche.",
        "fr": "Merci. Nous avons votre demande pour la chambre {room}. Ce sont les heures calmes : dites-nous si vous en avez besoin cette nuit.",
        "de": "Vielen Dank. Wir haben Ihre Anfrage für Zimmer {room}. Es ist gerade Nachtruhe. Bitte sagen Sie uns, falls Sie es noch heute Nacht brauchen.",
        "it": "Grazie. Abbiamo la sua richiesta per la camera {room}. Ora è orario di silenzio: ci dica se le serve stanotte.",
        "pt": "Obrigado. Temos o seu pedido para o quarto {room}. Estamos em horário de silêncio; diga-nos se precisa ainda esta noite.",
    },
    "recovery": {
        "en": "We're sorry about this. The team has been told, and we've asked a manager to follow up with you.",
        "es": "Lamentamos lo ocurrido. Hemos avisado al equipo y hemos pedido a un responsable que hable con usted.",
        "fr": "Nous sommes désolés. L'équipe est prévenue et nous avons demandé à un responsable de vous contacter.",
        "de": "Das tut uns leid. Das Team ist informiert, und wir haben eine Führungskraft gebeten, sich bei Ihnen zu melden.",
        "it": "Ci dispiace. Il team è stato avvisato e abbiamo chiesto a un responsabile di contattarla.",
        "pt": "Lamentamos o sucedido. A equipa foi avisada e pedimos a um responsável que fale consigo.",
    },
    "abuse": {
        "en": "We'd like to put this right. We've asked a manager to follow up with you.",
        "es": "Queremos solucionarlo. Hemos pedido a un responsable que hable con usted.",
        "fr": "Nous souhaitons régler cela. Nous avons demandé à un responsable de vous contacter.",
        "de": "Wir möchten das in Ordnung bringen. Wir haben eine Führungskraft gebeten, sich bei Ihnen zu melden.",
        "it": "Vogliamo risolvere la situazione. Abbiamo chiesto a un responsabile di contattarla.",
        "pt": "Queremos resolver isto. Pedimos a um responsável que fale consigo.",
    },
    "emergency": {
        "en": "We've alerted the hotel team about room {room}. If anyone is in danger, call the emergency services now.",
        "es": "Hemos avisado al equipo del hotel sobre la habitación {room}. Si alguien corre peligro, llame ahora a los servicios de emergencia.",
        "fr": "Nous avons alerté l'équipe de l'hôtel pour la chambre {room}. Si quelqu'un est en danger, appelez immédiatement les secours.",
        "de": "Wir haben das Hotelteam wegen Zimmer {room} alarmiert. Wenn jemand in Gefahr ist, rufen Sie sofort den Notruf.",
        "it": "Abbiamo allertato il personale dell'hotel per la camera {room}. Se qualcuno è in pericolo, chiami subito i soccorsi.",
        "pt": "Alertámos a equipa do hotel sobre o quarto {room}. Se alguém estiver em perigo, ligue já para os serviços de emergência.",
    },
    "self_harm": {
        "en": "Thank you for telling us. We've asked someone to come to room {room} to be with you. If you might act on these thoughts, please call the emergency services now.",
        "es": "Gracias por decírnoslo. Hemos pedido que alguien vaya a la habitación {room} para acompañarle. Si cree que puede hacerse daño, llame ahora a los servicios de emergencia.",
        "fr": "Merci de nous l'avoir dit. Nous avons demandé à quelqu'un de venir à la chambre {room} pour être avec vous. Si vous risquez de passer à l'acte, appelez tout de suite les secours.",
        "de": "Danke, dass Sie uns das sagen. Wir haben jemanden gebeten, zu Zimmer {room} zu kommen und bei Ihnen zu sein. Wenn Sie sich etwas antun könnten, rufen Sie bitte sofort den Notruf.",
        "it": "Grazie per avercelo detto. Abbiamo chiesto a qualcuno di venire alla camera {room} per starle vicino. Se pensa di farsi del male, chiami subito i soccorsi.",
        "pt": "Obrigado por nos dizer. Pedimos a alguém que vá ao quarto {room} para estar consigo. Se sente que pode magoar-se, ligue já para os serviços de emergência.",
    },
    "thanks": {
        "en": "You're welcome. Message us here if you need anything else.",
        "es": "De nada. Escríbanos aquí si necesita algo más.",
        "fr": "Avec plaisir. Écrivez-nous ici si vous avez besoin d'autre chose.",
        "de": "Gern geschehen. Schreiben Sie uns hier, wenn Sie noch etwas brauchen.",
        "it": "Prego. Ci scriva qui se le serve altro.",
        "pt": "De nada. Escreva-nos aqui se precisar de mais alguma coisa.",
    },
    "in_progress": {
        "en": "A member of the team is working on your request now.",
        "es": "Un miembro del equipo está atendiendo su solicitud ahora.",
        "fr": "Un membre de l'équipe s'occupe de votre demande en ce moment.",
        "de": "Ein Teammitglied kümmert sich gerade um Ihre Anfrage.",
        "it": "Un membro del team si sta occupando della sua richiesta.",
        "pt": "Um membro da equipa está a tratar do seu pedido agora.",
    },
    "completed": {
        "en": "Your request is complete. Message us here if you need anything else.",
        "es": "Su solicitud está completada. Escríbanos aquí si necesita algo más.",
        "fr": "Votre demande est terminée. Écrivez-nous ici si vous avez besoin d'autre chose.",
        "de": "Ihre Anfrage ist erledigt. Schreiben Sie uns hier, wenn Sie noch etwas brauchen.",
        "it": "La sua richiesta è stata completata. Ci scriva qui se le serve altro.",
        "pt": "O seu pedido está concluído. Escreva-nos aqui se precisar de mais alguma coisa.",
    },
    "cancelled": {
        "en": "Your request has been cancelled. Message us here if that's not what you expected.",
        "es": "Su solicitud ha sido cancelada. Escríbanos aquí si no es lo que esperaba.",
        "fr": "Votre demande a été annulée. Écrivez-nous ici si ce n'est pas ce que vous attendiez.",
        "de": "Ihre Anfrage wurde storniert. Schreiben Sie uns hier, falls das nicht stimmt.",
        "it": "La sua richiesta è stata annullata. Ci scriva qui se non è quello che si aspettava.",
        "pt": "O seu pedido foi cancelado. Escreva-nos aqui se não era o que esperava.",
    },
}
BUILT_IN_LANGUAGES = frozenset(REPLIES["team"])

_LANGUAGE_TAG = re.compile(r"[a-z]{2,3}(?:-[a-z0-9]{2,8})*")

_TRANSLATE_SYSTEM = """\
Translate a short hotel message into the language with the given BCP 47 tag.
Keep numbers exactly as they are. Be polite and plain. Output only the
translation: no quotes, notes or greeting.
"""


def reply(
    key: str,
    language: str | None,
    room: str = "",
    llm: LLMClient | None = None,
    deadline: Deadline | None = None,
) -> GuestReply:
    """Return the reply in the guest's language, with the locale actually used."""
    tag = (language or "en").strip().lower().replace("_", "-")
    base = tag.split("-")[0]
    variants = REPLIES[key]
    if base in variants:
        return GuestReply(message=variants[base].format(room=room), locale=base)

    english = variants["en"].format(room=room)
    if llm is not None and deadline is not None and _LANGUAGE_TAG.fullmatch(tag):
        translated = _translate(english, tag, room, llm, deadline)
        if translated:
            return GuestReply(message=translated, locale=tag)
    return GuestReply(message=english, locale="en")


def _translate(english: str, tag: str, room: str, llm: LLMClient, deadline: Deadline) -> str | None:
    try:
        text = call_within(
            deadline,
            lambda: llm.reply_text(
                system=_TRANSLATE_SYSTEM, user=f"Tag: {tag}\nMessage: {english}"
            ),
        ).strip()
    except Exception as error:
        log.warning("translation_failed", extra={"error_type": type(error).__name__})
        return None
    lost_room = room in english and room not in text
    if not text or len(text) > 4 * len(english) or lost_room or "http" in text.lower():
        log.warning("translation_rejected", extra={"language": tag})
        return None
    return text
