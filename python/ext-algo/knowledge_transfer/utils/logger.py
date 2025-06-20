import logging
import os


def get_logger(name, level=None) -> logging.Logger:
    handler = logging.StreamHandler()

    handler.setFormatter(
        logging.Formatter(
            "%(asctime)s [%(levelname)s] [%(filename)s L:%(lineno)d %(funcName)s] %(message)s"
        )
    )
    logger = logging.getLogger(name)
    logger.addHandler(handler)
    logger.propagate = False

    log_level: str = (
        os.getenv("LOG_LEVEL", "INFO").upper() if level is None else level.upper()
    )
    if log_level == "DEBUG":
        logger.setLevel(logging.DEBUG)
    elif log_level == "INFO":
        logger.setLevel(logging.INFO)
    elif log_level == "ERROR":
        logger.setLevel(logging.ERROR)
    else:
        logger.setLevel(logging.WARNING)

    return logger
